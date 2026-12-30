// Isolated host refresh. BEFORE91 is optional, and must point to a pre-fix runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainThread, threadId } from 'node:worker_threads';
import { setTimeout as delay } from 'node:timers/promises';
import { summarize } from './soak-report89.mjs';

const fsp = fs.promises;
const root = process.env.RUNTIME91 || '.runtime-ts';
const load = (module, dir = root) => import(pathToFileURL(path.resolve(dir, 'src', module + '.js')));
const { createPluginHosts } = await load('plugin-hosts');
const { createSandboxedPluginHost, listCandidateExtensionFiles } = await load('plugin-host');
const { getFallbackReasons } = await load('runtime-error-telemetry');
const round = n => Math.round(n * 1000) / 1000;
async function fixture(t, n = 1) {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'host91-'));
  t.after(() => fsp.rm(tmp, {recursive:true, force:true, maxRetries:4, retryDelay:100}));
  const extensionsDir = path.join(tmp, 'extensions');
  const opts = { extensionsDir, sandboxHomeDir:path.join(tmp,'sandbox') };
  async function install(name, id, version='1') {
    const folder = path.join(extensionsDir,name);
    await fsp.mkdir(folder,{recursive:true});
    await fsp.writeFile(path.join(folder,'index.mjs'), 'export default {name:"Test"}');
    await fsp.writeFile(path.join(folder,'extension.json'), '\uFEFF' + JSON.stringify({id,version,privateValue:'must-not-leak'}));
  }
  const disabledIds = [];
  for (let i=0; i<n; i++) {
    const key = String(i).padStart(3,'0');
    await install('dir'+key,'test'+key);
    disabledIds.push('test'+key);
  }
  const file = path.join(extensionsDir,'dir000','extension.json');
  return { tmp, opts, install, disabledIds, file };
}

async function probe({opts,disabledIds}, label, scenario, count) {
  const {createPluginHosts: pool} = await load('plugin-hosts',label==='before'?process.env.BEFORE91:root);
  const hosts=pool(opts);
  const slow=scenario==='slow';
  const hits={}, stacks={}, restore=[], gaps=[];
  let maxSync=0, sync=0, injected=0, running=0, peak=0, heartbeat=0, sleeping=false;
  function patch(api,key,asyncOp) {
    const original=api[key];
    restore.push(()=>{api[key]=original});
    api[key]=function(file,...args) {
      if(typeof file!=='string'||!file.startsWith(opts.extensionsDir)) return original.call(this,file,...args);
      const op=(asyncOp?'async.':'')+key;
      hits[op]=(hits[op]??0)+1;
      if(!stacks[op] || (op==='existsSync' && path.basename(file)==='extension.json'&&!stacks[op].some(x=>x.includes('readHostJsonSafe')))) stacks[op]=new Error().stack.split('\n').filter(row=>row.includes('plugin-host'))
        .slice(0,5).map(row=>row.trim().replace(/(?:file:|[A-Za-z]:).*[\\/](plugin-hosts?\.js)/,'$1'));
      const wait=slow && !injected && path.basename(file)==='extension.json' && ['existsSync','readFile'].includes(key);
      if(wait) injected++;
      if(asyncOp) return (async()=>{
        peak=Math.max(peak,++running);
        try {
          if(wait) {sleeping=true;await delay(240);sleeping=false}
          return await original.call(this,file,...args);
        } finally {running--}
      })();
      sync++;
      const start=performance.now();
      try {
        if(wait) {sleeping=true; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,240);sleeping=false}
        return original.call(this,file,...args);
      } finally {maxSync=Math.max(maxSync,performance.now()-start)}
    };
  }
  for(const key of ['existsSync','readFileSync','readdirSync','statSync','accessSync']) patch(fs,key,false);
  for(const key of ['readdir','stat','readFile','access']) patch(fsp,key,true);
  let last=performance.now(), result, elapsed;
  const timer=setInterval(()=>{
    const now=performance.now();gaps.push(now-last);last=now;
    if(sleeping) heartbeat++;
  },5);
  try {
    await delay(960);
    const start=performance.now();
    for(let i=0;i<count;i++) {
      const entries=await hosts.reload({disabledIds});
      result=entries.map(e=>[e.id,e.version,e.skippedDisabled]);
      assert.deepEqual(result, disabledIds.map(id=>[id,'1',true]));
      assert.ok(!JSON.stringify(entries).includes('must-not-leak'));
      assert.equal(hosts.getChildPid(),0);
    }
    elapsed=performance.now()-start;
    await delay(1050);
  } finally {
    clearInterval(timer);
    for(const undo of restore) undo();
    await hosts.close();
  }
  gaps.sort((a,b)=>a-b);
  const pct=p=>gaps[Math.ceil(gaps.length*p)-1];
  const window={lagP95ms:pct(.95),lagP99ms:pct(.99),lagMaxMs:pct(1)};
  const report=summarize([JSON.stringify({event:'start',seconds:2,interval:2,samples:count}),
    JSON.stringify({event:'sample',seq:1,elapsedMs:gaps.reduce((a,b)=>a+b,0),...window,
      rssMiB:process.memoryUsage.rss()/1048576,handles:process.getActiveResourcesInfo().length,
      timers:process.getActiveResourcesInfo().filter(x=>x==='Timeout').length,workers:0,pluginHosts:0,
      replyP95ms:0,io:{calls:sync,slow:sync&&slow?1:0,failures:0,overflow:0,maxMs:maxSync,top:[]}})].join('\n'));
  console.log(JSON.stringify({label,scenario,isMainThread,threadId,count,plugins:result.length,hits,stacks,
    maxSyncMs:round(maxSync),elapsedMs:round(elapsed),heartbeat,peak,...window,overBudget:report.overBudget}));
  assert.equal(isMainThread,true);
  if(slow) assert.equal(injected,1,'missed slow metadata probe');
  if(label==='before') {
    assert.ok(hits.existsSync>0);
    if(slow) assert.ok(maxSync>=200&&window.lagMaxMs>=200);
  } else {
    assert.equal(sync,0);
    assert.ok(hits['async.readFile']>=disabledIds.length*count);
    assert.ok(peak<=4);
    if(slow) assert.ok(heartbeat>=6);
    assert.equal(report.overBudget,0);
  }
  return result;
}
test('P0 plugin manifests: normal, slow storage and repeated scans', async t=>{
  for(const [scenario,n,count] of [['normal',8,1],['slow',8,1],['stress',64,4]]) {
    const data=await fixture(t,n);
    const before=process.env.BEFORE91 && await probe(data,'before',scenario,count);
    const after=await probe(data,'after',scenario,count);
    if(before) assert.deepEqual(before,after);
  }
});
test('host lifecycle, malformed JSON, missing/denied files and scoped reload',async t=>{
  const {opts,file,install,disabledIds}=await fixture(t);
  const hosts=createPluginHosts(opts);
  const rootDir=opts.extensionsDir;
  const read=fsp.readFile;
  try {
    await install('fluidsynth-composer','fluidsynth-composer');
    disabledIds.push('fluidsynth-composer');
    await fsp.writeFile(path.join(rootDir,'standalone.js'),'export default {}');
    await fsp.writeFile(path.join(rootDir,'.hidden.js'),'throw Error()');
    await fsp.writeFile(path.join(rootDir,'skip.example.js'),'throw Error()');
    disabledIds.push('standalone');
    const sync=listCandidateExtensionFiles(rootDir);
    let rows=await hosts.reload({disabledIds});
    assert.deepEqual(rows.map(r=>r.fileName.split(path.sep)[0]),sync.map(e=>e.name));
    assert.equal(hosts.getChildPid(),0);
    const [row]=await hosts.reload({disabledIds:['fluidsynth-composer','standalone']});
    assert.equal(row.id,'test000');
    assert.ok(!row.loadFailed&&!row.skippedDisabled);
    assert.ok(hosts.getChildPid()>0);
    await install('dir000','test000','2');
    rows=await hosts.reload({disabledIds});
    assert.equal(hosts.getChildPid(),0);
    assert.equal(rows[0].version,'2');
    await fsp.unlink(file);
    const byFolder=['dir000','standalone','fluidsynth-composer'];
    assert.equal((await hosts.reload({disabledIds:byFolder}))[0].id,'dir000');
    const malformed='{"privateValue":"must-not-leak"';
    await fsp.writeFile(file,malformed);
    assert.equal((await hosts.reload({disabledIds:byFolder}))[0].id,'dir000');
    assert.equal(await read(file,'utf8'),malformed);
    assert.ok(Object.entries(getFallbackReasons()).some(([key,r])=>key.startsWith('plugin-host:')&&r.category==='parse'));
    await install('dir000','test000','3');
    fsp.readFile=async (p,...args)=>{
      if(p===file) throw Object.assign(Error('must-not-leak'),{code:'EACCES'});
      return read(p,...args);
    };
    assert.equal((await hosts.reload({disabledIds:byFolder}))[0].id,'dir000');
    assert.equal(hosts.getChildPid(),0);
    const diagnostics=getFallbackReasons();
    assert.ok(Object.entries(diagnostics).some(([key,r])=>key.startsWith('plugin-host:')&&r.category==='EACCES'));
    assert.doesNotMatch(JSON.stringify(diagnostics),/dir000|must-not-leak/);
    fsp.readFile=read;
    await fsp.rm(path.dirname(file),{recursive:true});
    assert.equal((await hosts.reload({disabledIds,scope:'shared',warm:true})).length,2);
  } finally {fsp.readFile=read; await hosts.close()}
});

test('atomic manifest replacement cannot publish stale metadata',async t=>{
  const {opts,file}=await fixture(t);
  const host=createSandboxedPluginHost(opts);
  const read=fsp.readFile;
  let replaced=false;
  try {
    fsp.readFile=async(p,...args)=>{
      const raw=await read(p,...args);
      if(!replaced&&p===file){
        replaced=true;
        await fsp.writeFile(file+'.new',JSON.stringify({id:'new-id',version:'2'}));
        await fsp.rename(file+'.new',file);
      }
      return raw;
    };
    const result=await host.reload({disabledIds:['new-id']});
    assert.ok(replaced);
    assert.equal(host.getChildPid(),0);
    assert.equal(result[0].id,'new-id');
    assert.equal(result[0].version,'2');
  } finally {fsp.readFile=read;await host.close()}
});

test('a pending scan cannot launch a child after closure or supersede disable',async t=>{
  for (const close of [true,false]) {
    const {opts,file,disabledIds}=await fixture(t);
    const host=createSandboxedPluginHost(opts);
    const gate=Promise.withResolvers(), ready=Promise.withResolvers();
    const read=fsp.readFile;
    let held=false;
    try {
      fsp.readFile=async(p,...args)=>{
        if(p===file&&!held){held=true;ready.resolve();await gate.promise}
        return read(p,...args);
      };
      const first=host.reload();
      await Promise.race([ready.promise,first.then(()=>assert.fail('metadata hook missed'))]);
      const next=close ? host.close() : host.reload({disabledIds});
      gate.resolve();
      const [stale]=await Promise.all([first,next]);
      assert.deepEqual(stale,[]);
      if(!close) assert.equal(host.list()[0].skippedDisabled,true);
      assert.equal(host.getChildPid(),0);
    } finally {gate.resolve(); fsp.readFile=read;await host.close()}
  }
});


test('the manager rechecks disable during discovery; concurrent refreshes keep settings',async t=>{
  const {opts,tmp,file}=await fixture(t);
  const {createExtensionManager}=await load('extensions-loader');
  const cfg=path.join(tmp,'extensions-config.json');
  const raw=JSON.stringify({configs:{test000:{privateValue:'synthetic-only'}}});
  await fsp.writeFile(cfg,raw);
  const manager=createExtensionManager({extensionsDir:opts.extensionsDir,stateDir:tmp});
  const read=fsp.readFile;
  const gate=Promise.withResolvers(),ready=Promise.withResolvers();
  try {
    await manager.init();
    assert.equal(manager.getStats().enabledCount,1);
    fsp.readFile=async(p,...args)=>{
      if(p===file){ready.resolve();await gate.promise}
      return read(p,...args);
    };
    const first=manager.reload();
    await Promise.race([ready.promise,first.then(()=>assert.fail('metadata hook missed'))]);
    assert.equal(manager.setEnabled('test000',false).ok,true);
    gate.resolve();
    await first;
    assert.equal(manager.getStats().sandboxPid,0);
    const lists=await Promise.all(Array.from({length:6},()=>manager.reload()));
    for(const list of lists) assert.equal(list[0].enabled,false);
    assert.equal(manager.getStats().sandboxPid,0);
    assert.equal(await read(cfg,'utf8'),raw);
  } finally {gate.resolve(); fsp.readFile=read;manager.close()}
});

test('superseded pool discovery never re-enables a disabled extension',async t=>{
  const {opts,file,disabledIds}=await fixture(t);
  const hosts=createPluginHosts(opts);
  const read=fsp.readFile;
  const gate=Promise.withResolvers(),ready=Promise.withResolvers();
  let entered=false;
  try {
    fsp.readFile=async(p,...args)=>{
      if(!entered && p===file){entered=true;ready.resolve();await gate.promise}
      return read(p,...args);
    };
    const first=hosts.reload();
    await Promise.race([ready.promise,first.then(()=>assert.fail('metadata hook missed'))]);
    const disabled=await hosts.reload({disabledIds});
    assert.equal(disabled[0].skippedDisabled,true);
    gate.resolve();
    await assert.rejects(first,{name:'AbortError'});
    assert.equal(hosts.getChildPid(),0);
  } finally {gate.resolve();fsp.readFile=read;await hosts.close()}
});

test('Lite manager reloading never invokes metadata or starts workers',async t=>{
  const {opts,tmp}=await fixture(t);
  const {activateBridgeMode}=await load('v5/lite-runtime-mode');
  const {createExtensionManager}=await load('extensions-loader');
  activateBridgeMode(true);
  const manager=createExtensionManager({extensionsDir:opts.extensionsDir,stateDir:tmp});
  const read=fsp.readdir;
  let hits=0;
  fsp.readdir=async(p,...args)=>{if(p===opts.extensionsDir)hits++;return read(p,...args)};
  try {
    await manager.init();
    await Promise.all(Array.from({length:10},()=>manager.reload()));
    assert.deepEqual(manager.list(),[]);
    assert.equal(hits,0);
  } finally {fsp.readdir=read;manager.close()}
});
