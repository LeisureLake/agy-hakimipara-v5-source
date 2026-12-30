import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {isMainThread} from 'node:worker_threads';
import {atomicWriteJson, registerConfigSnapshotHook} from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import {postSecurity} from '../.runtime-ts/src/v5/whitelist-settings.js';
import {createDeliveryCursorManager} from '../.runtime-ts/src/bridge/delivery-cursors.js';

function setup(t) {
  const root=fs.mkdtempSync(join(tmpdir(),'write94-'));
  const file=join(root,'config.json');
  const cfg={};
  const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
  fs.writeFileSync(file,JSON.stringify({preserved:42}));
  const replies=[];
  const save=(body)=>postSecurity({ROOT:root,cfg,atomicWriteJson,readConfigObject:read,readBody:async()=>body,
    sendJson:r=>replies.push(r),log:()=>{}});
  const manager=createDeliveryCursorManager({stateDir:root,reverse:new Map([['a','one'],['b','two']]),
    readJsonSafe:()=>null,atomicWriteJson});
  t.after(()=>{registerConfigSnapshotHook('',null);fs.rmSync(root,{recursive:true,force:true});});
  return {root,manager,file,cfg,read,save,replies};
}
const fail=code=>{throw Object.assign(new Error(code),{code});};
function occupy(t,file,code='EBUSY',times=Infinity){
  const stats={renames:0, writes:0,sync:0};
  for(const [api,rename,write] of [[fs,'renameSync','writeFileSync'],[fs.promises,'rename','writeFile']]){
    const mv=api[rename].bind(api),put=api[write].bind(api);
    t.mock.method(api,rename,(src,to)=>{
      if(to===file){
        if(api===fs)stats.sync++;
        if(++stats.renames<=times)fail(code);
      }
      return mv(src,to);
    });
    t.mock.method(api,write,(to,...args)=>{
      if(to===file && ++stats.writes<=2)fail(code);
      return put(to,...args);
    });
  }
  return stats;
}
test('security config update pumps timers and publishes runtime settings only after durable write',async t=>{
  const {file,save,cfg,replies,read,root}=setup(t);
  const stats=occupy(t,file);
  const snapshots=[];
  registerConfigSnapshotHook(file,f=>snapshots.push(read(f)));
  const start=performance.now(),ticks=[start];
  const timer=setInterval(()=>ticks.push(performance.now()),10);
  try{
    const pending=save({interceptNotify:false});
    await new Promise(r=>setTimeout(r,60));
    const premature=!!cfg.security || replies.length>0;
    await pending;
    ticks.push(performance.now());
    const gaps=ticks.slice(1).map((v,i)=>v-ticks[i]).sort((a,b)=>a-b);
    const pct=p=>gaps[Math.ceil(gaps.length*p)-1];
    t.diagnostic(JSON.stringify({elapsed:ticks.at(-1)-start,p95:pct(.95),p99:pct(.99),max:pct(1),isMainThread,...stats}));
    assert.deepEqual(replies.map(r=>r.ok),[true]);
    assert.equal(read(file).security.interceptNotify,false);
    assert.equal(read(file).preserved,42);
    assert.deepEqual(snapshots,[{preserved:42}]);
    assert.deepEqual(fs.readdirSync(root),['config.json']);
    assert.equal(premature,false);
    assert.deepEqual(stats,{renames:4,writes:3,sync:0});
    assert.ok(pct(.95)<=20&&pct(.99)<=50&&pct(1)<=100);
  }finally{clearInterval(timer);}
});
test('concurrent security changes merge against latest stored value',async t=>{
  const {file,save,read}=setup(t);
  occupy(t,file,'EBUSY',1);
  await Promise.all([save({interceptNotify:false}),save({interceptNotifyOwner:false})]);
  const {security}=read(file);
  assert.equal(security.interceptNotify,false);
  assert.equal(security.interceptNotifyOwner,false);
});
for(const code of ['ENOSPC','EROFS'])test(code+' leaves access policy untouched',async t=>{
  const {file,save,read,cfg,replies,root}=setup(t);
  occupy(t,file,code);
  await assert.rejects(save({interceptNotify:false}),{code});
  assert.deepEqual(read(file),{preserved:42});
  assert.deepEqual(cfg,{});assert.deepEqual(replies,[]);
  assert.deepEqual(fs.readdirSync(root),['config.json']);
});
test('cursor commit serializes sessions without publishing a failed watermark',async t=>{
  const {manager,root,read}=setup(t);
  const file=join(root,'delivery-cursors.json');
  const stats=occupy(t,file,'ENOSPC',1);
  await assert.rejects(async()=>manager.markTurnStarted('a','a1',1),{code:'ENOSPC'});
  assert.equal(manager.deliveryCursors.has('a'),false);
  await Promise.all([manager.markTurnStarted('a','a1',1),manager.markTurnStarted('b','b1',2),manager.markTurnDelivered('a','a1',3)]);
  const {sessions}=read(file);
  assert.equal(sessions.a.deliveredSeq,3);
  assert.equal(sessions.b.inflightSeq,2);
  assert.equal(stats.sync,0);
  assert.deepEqual(fs.readdirSync(root),['config.json','delivery-cursors.json']);
});
import {createSlangRuntime} from '../.runtime-ts/src/bridge/slang-runtime.js';
test('revocation while renaming cannot revive a learner session',async t=>{
  const {root}=setup(t);
  const file=join(root,'learner.json');
  let current=null;
  const ok=value=>({result:{ok:true,value}});
  const api={events:{follow:()=>assert.fail('retired')},workspace:{create:async()=>ok({workspace:{workspaceId:'w'}})},
    sessions:{create:async()=>ok({sessionId:'retired'})}};
  const runtime=createSlangRuntime({STATE_DIR:root,SLANG_SESSION_FILE:file,getCfg:()=>({}),getApi:()=>api,
    getIsAgyBackend:()=>false,readJsonSafe:()=>null,resolvePresetName:()=>'safe',atomicWriteJson,
    getSlangLearnerSessionId:()=>current,setSlangLearnerSessionId:v=>{current=v;},
    learnerSessions:new Set(),learnerWaiters:new Map(),learnerCollectors:new Map(),
    ensureChatModel:async()=>{},stopRetiredSessionWork:()=>{},log:()=>{}});
  const move=fs.promises.rename.bind(fs.promises);
  t.mock.method(fs.promises,'rename',async(src,target)=>{
    if(target===file)runtime.invalidateSlangLearnerSession();
    return move(src,target);
  });
  await assert.rejects(runtime.ensureSlangLearnerSession(),/撤销/);
  assert.equal(current,null);
  assert.equal(fs.existsSync(file),false);
});
test('synchronous stale writes are refused while the asynchronous owner holds the destination',async t=>{
  const {file,read}=setup(t);
  const pending=atomicWriteJson.async(file,{first:1});
  assert.throws(()=>atomicWriteJson(file,{second:2}),{code:'EBUSY'});
  await pending;
  assert.deepEqual(read(file),{first:1});
  atomicWriteJson(file,{second:2});
  assert.deepEqual(read(file),{second:2});
});
function replay(root,send) {
  const reverse=new Map([['a','group:1']]);
  const records=['first','second'].flatMap((turn,i)=>[
    {seq:i*3+1,type:'turn/start',data:{turn}},
    {seq:i*3+2,type:'assistant/message',data:{turn,message:{content:[{type:'text',text:turn}]}}},
    {seq:i*3+3,type:'turn/end',data:{turn,reason:{kind:'completed'}}}
  ]);
  const manager=createDeliveryCursorManager({stateDir:root,reverse,readJsonSafe:(file,fb)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):fb,
    atomicWriteJson,isCurrentSession:(key,id)=>reverse.get(id)===key,mdToPlain:v=>v,getCurrentMode:()=>'chat',
    shouldBlockSilentReply:()=>false,isSilentMarker:()=>false,shouldAuditKey:()=>false,sendToQQ:send,
    lastSendSucceeded:()=>true,appendActivity:()=>{}});
  return {manager,reverse,run:()=>manager.replayCompletedTurns('a',records)};
}
test('replay after a failed commit persists the already sent turn before processing another',async t=>{
  const {root}=setup(t);
  const sent=[];
  const send=async (k,v)=>sent.push(v);
  const {manager,run}=replay(root,send);
  await manager.markTurnStarted('a','first',1);
  occupy(t,join(root,'delivery-cursors.json'),'ENOSPC',1);
  await assert.rejects(run(),{code:'ENOSPC'});
  assert.equal(manager.deliveryCursors.get('a').deliveredSeq,-1);
  assert.deepEqual(sent,['first']);
  await run();
  await replay(root,send).run();
  assert.deepEqual(sent,['first','second']);
});
test('changing the group while a replay is suspended stops subsequent sends',async t=>{
  const {root}=setup(t);
  const sent=[];
  const {manager,run,reverse}=replay(root,async(k,v)=>{sent.push(v);reverse.set('a','group:2');});
  await manager.markTurnStarted('a','first',1);
  await run();
  assert.deepEqual(sent,['first']);
});

test('negative replay receipt wins over a stale success from another send',async t=>{
  const {root}=setup(t);
  const {manager,run}=replay(root,async()=>false);
  await manager.markTurnStarted('a','first',1);
  await run();
  assert.equal(manager.deliveryCursors.get('a').deliveredSeq,-1);
});
