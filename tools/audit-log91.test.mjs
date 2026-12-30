// Run in a dedicated node --test process. BEFORE91 points to a frozen pre-change runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import io from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {threadId,isMainThread} from 'node:worker_threads';

const current=process.env.LOG_RUNTIME91||'.runtime-ts';
const load=(dir,module)=>import(pathToFileURL(resolve(dir,'src',module+'.js')).href);
async function setup(t,dir=current) {
  const root=await io.mkdtemp(join(tmpdir(),'cap91-'));
  t.after(()=>io.rm(root,{force:true,recursive:true,maxRetries:3}));
  const {createBootstrapFsAndLockManager}=await load(dir,'bridge/bootstrap-fs-and-lock');
  const activity=join(root,'activity.log'),bridge=join(root,'bridge.log');
  const m=createBootstrapFsAndLockManager({
    ROOT:root,CODE_ROOT:root,PLUGIN_VERSION:'test',STATE_DIR:root,ACTIVITY_LOG:activity,BRIDGE_LOG:bridge,
    STATE_FILE:join(root,'state.json'),ROLE_STATE_FILE:join(root,'roles.json'),getRolesDir:()=>root,
    canonicalV2Key:s=>s,redactSensitiveText:s=>s.replaceAll('private','***'),getState:()=>({}),setState(){}
  });
  return {m,activity,bridge,root};
}
const waitSync=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
function instrument(root,ms) {
  const restore=[],calls={},sites={},syncTimes=[];
  let injected=false,heartbeats=0,during=0;
  const measure=(name)=>{
    calls[name]=(calls[name]||0)+1;
    sites[name]??=new Error().stack.split('\n').filter(s=>/bootstrap-fs-and-lock|v5-capped-log/.test(s))
      .slice(0,3).map(s=>s.trim().replace(/file:.*\/src\/bridge\//,''));
    const inject=!injected && name.startsWith('appendFile');
    if(inject) injected=true;
    return inject;
  };
  for(const op of ['mkdir','readFile','appendFile','rename','writeFile']) {
    const sync=op+'Sync',asyncOrig=io[op],syncOrig=fs[sync];
    restore.push(()=>{fs[sync]=syncOrig;io[op]=asyncOrig});
    io[op]=async function(file,...args) {
      if(String(file).startsWith(root)&&measure(op)&&ms) {
        const n=heartbeats;
        await delay(ms);
        during=heartbeats-n;
      }
      return asyncOrig(file,...args);
    };
    fs[sync]=function(file,...args) {
      if(!String(file).startsWith(root)) return syncOrig(file,...args);
      const start=performance.now();
      if(measure(sync)&&ms) waitSync(ms);
      try {return syncOrig(file,...args)}
      finally {syncTimes.push(performance.now()-start)}
    };
  }
  return {tick:()=>heartbeats++,stop:()=>{
    for(const fn of restore)fn();
    return {calls,sites,threadId,isMainThread,injected,during,syncCalls:syncTimes.length,maxSyncMs:Math.max(0,...syncTimes)};
  }};
}
async function measure(t,dir,stage,workload) {
  const {m,root,activity,bridge}=await setup(t,dir);
  const ms=workload==='slow'?240:0;
  const count=workload==='burst'?504:4;
  const gaps=[];
  let prev=performance.now(),info,elapsedMs;
  const probe=instrument(root,ms);
  const tick=()=>{const now=performance.now();gaps.push(now-prev);prev=now;probe.tick()};
  const timer=setInterval(tick,5);
  const original=console.log;
  console.log=()=>{};
  try {
    await delay(25);
    const start=performance.now();
    for(let i=0;i<count;i++) {
      m.appendActivity('private\nx'+i);
      m.log('private\ny'+i);
    }
    if(stage==='after') assert.equal(await m.flushLogs(),true);
    elapsedMs=performance.now()-start;
    await delay(25);
  } finally {
    clearInterval(timer);console.log=original;info=probe.stop();
  }
  const lines=async f=>(await io.readFile(f,'utf8')).trimEnd().split('\n').map(s=>s.slice(s.indexOf('***')));
  const a=count>500?[...await lines(activity+'.1'),...await lines(activity)]:await lines(activity);
  const b=await lines(bridge);
  for(const [arr,key] of [[a,'x'],[b,'y']]) assert.deepEqual(arr,Array.from({length:count},(_,i)=>'*** '+key+i));
  gaps.sort((a,b)=>a-b);
  const pct=n=>gaps[Math.ceil(gaps.length*n)-1];
  const stats={...info,elapsedMs,lagP95ms:pct(.95),lagP99ms:pct(.99),lagMaxMs:pct(1),orderedRecords:2*count};
  console.log(JSON.stringify({stage,workload,...stats}));
  assert.ok(info.injected && info.isMainThread);
  if(stage==='after'){
    assert.equal(info.syncCalls,0);
    if(ms)assert.ok(info.during>=10);
    assert.ok(stats.lagP95ms<=20 && stats.lagP99ms<=50 && stats.lagMaxMs<=100);
  } else if(ms)assert.ok(info.maxSyncMs>=ms-2 && stats.lagMaxMs>=ms-2);
}
for(const workload of ['slow','normal','burst'])test('real capped logs '+workload,async t=>{
  if(process.env.BEFORE91)await measure(t,process.env.BEFORE91,'before',workload);
  await measure(t,current,'after',workload);
});
test('pre-existing activity and tools, exact rollover, same file order and immediate redaction',async t=>{
  const {m,activity,root}=await setup(t);
  await io.writeFile(activity,'seed\n'.repeat(499));
  m.appendActivity('private\nline');
  assert.match(m.readActivityTail(1),/\*\*\* line$/);
  assert.equal(await m.flushLogs(),true);
  m.appendActivity('roll');
  assert.equal(m.readActivityTail(1),'');
  const file=join(root,'tool.jsonl');
  const append=m.createQueuedLogger(file,2),appendAgain=m.createQueuedLogger(file,2);
  append('a\n');appendAgain('b\n');append('c\n');appendAgain('d\n');
  assert.equal(await m.flushLogs(),true);
  assert.equal(await io.readFile(file+'.1','utf8'),'a\nb\nc\n');
  assert.equal(await io.readFile(file,'utf8'),'d\n');
  assert.match(await io.readFile(activity+'.1','utf8'),/\*\*\* line\n.*roll\n$/);
  assert.equal(await m.readActivityTailAsync(1),'');
});
test('safe failure, retry, no recursive logging, no truncation on EBUSY',async t=>{
  const {m,root}=await setup(t);
  const file=join(root,'test.log'),write=m.createQueuedLogger(file,1);
  const orig=io.appendFile,ren=io.rename;
  let calls=0;
  for(const code of ['ENOSPC','EROFS','EBUSY']){
    io.appendFile=async()=>{calls++;throw Object.assign(Error('private'),{code})};
    try {write('private\n');assert.equal(await m.flushLogs(),false)} finally {io.appendFile=orig}
  }
  assert.equal(calls,3);
  io.rename=async()=>{throw Object.assign(Error('private'),{code:'EBUSY'})};
  try {write('first\n');write('second\n');assert.equal(await m.flushLogs(),false)} finally {io.rename=ren}
  assert.equal(await io.readFile(file,'utf8'),'first\nsecond\n');
  write('third\n');
  assert.equal(await m.flushLogs(),true);
  assert.equal(await io.readFile(file+'.1','utf8'),'first\nsecond\n');
  assert.equal(await io.readFile(file,'utf8'),'third\n');
  const telemetry=await load(current,'runtime-error-telemetry');
  assert.equal(telemetry.getFallbackReasons()['bridge.logs:write:rotate'].category,'EBUSY');
  assert.ok(!JSON.stringify(telemetry.getFallbackReasons()).includes('private'));
});
test('bounded bytes and count, explicit backpressure and timeout diagnostics',async t=>{
  const {m,root}=await setup(t);
  const write=m.createQueuedLogger(join(root,'bounded.log'),5000);
  const orig=io.appendFile;
  let unblock;
  const gate=new Promise(resolve=>{unblock=resolve});
  io.appendFile=async (...args)=>{await gate;return orig(...args)};
  try {
    assert.equal(write('x'.repeat(4194305)),false);
    for(let i=0;i<4096;i++)assert.equal(write('x\n'),true);
    assert.equal(write('y\n'),false);
    assert.equal(await m.flushLogs(15),false);
    const stats=m.logQueueStats().find(x=>x.pending===4096);
    console.log('queue peak',stats);
    assert.equal(stats.peakBytes,8192);assert.equal(stats.dropped,2);
    const telemetry=await load(current,'runtime-error-telemetry');
    assert.ok(telemetry.getFallbackCounts()['bridge.logs:cleanup:flushTimeout']);
  } finally {unblock();io.appendFile=orig}
  await m.flushLogs();
  assert.equal((await io.readFile(join(root,'bounded.log'),'utf8')).split('\n').length,4097);
  assert.ok(m.logQueueStats().every(x=>!x.pending && !x.bytes));
});
test('shutdown drains after final save and before exit, single-flight',async t=>{
  const {m,activity}=await setup(t);
  const {createGracefulShutdownController}=await load(current,'bridge/v5-shutdown');
  const steps=[];
  const c=createGracefulShutdownController({saveState(){m.appendActivity('final')},
    releaseLock:async()=>{await m.flushLogs();steps.push('drain')},exitFn(){steps.push('exit')}});
  await Promise.all([c.exitBridgeGracefully(),c.exitBridgeGracefully()]);
  assert.deepEqual(steps,['drain','exit']);
  assert.match(await io.readFile(activity,'utf8'),/final\n$/);
});
test('console restart awaits subsystem final record, save and drain before exit',async t=>{
  const {m,activity,root}=await setup(t);
  const {postRestart}=await load(current,'v5/admin-restart');
  const order=[],oldExit=process.exit,oldTimer=globalThis.setTimeout;
  const oldStop=globalThis.__qqCatGracefulStopSubsystems;
  let callback;
  globalThis.__qqCatGracefulStopSubsystems=async()=>{await delay(10);m.appendActivity('stopped');order.push('stop')};
  globalThis.setTimeout=(cb,ms,...args)=>{
    if(ms===120){callback=cb;return {}}
    return oldTimer(cb,ms,...args);
  };
  process.exit=code=>order.push('exit'+code);
  try {
    assert.equal(await postRestart({req:{headers:{}},url:new URL('http://localhost/api/restart?noSelfSpawn=1'),
      log:m.appendActivity,ROOT:root,STATE_DIR:root,sendJson:reply=>assert.equal(reply.selfRespawn,false),
      ctx:{saveState(){m.appendActivity('saved');order.push('save')},saveSocialV2State(){},
        async releaseLock(){assert.equal(await m.flushLogs(),true);order.push('release')}}}),true);
    assert.equal(typeof callback,'function');
    await callback();
    assert.deepEqual(order,['stop','save','release','exit0']);
    assert.match(await io.readFile(activity,'utf8'),/stopped\n.*saved\n$/);
  } finally {
    process.exit=oldExit;
    globalThis.setTimeout=oldTimer;
    if(oldStop===undefined)delete globalThis.__qqCatGracefulStopSubsystems;
    else globalThis.__qqCatGracefulStopSubsystems=oldStop;
  }
});
