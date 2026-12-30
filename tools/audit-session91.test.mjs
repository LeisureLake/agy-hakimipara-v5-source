// Standalone synthetic homes and a custom in-memory transport. No desktop or network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os, { homedir, tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { syncBuiltinESMExports } from 'node:module';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import { isMainThread, threadId } from 'node:worker_threads';
import { summarize } from './soak-report89.mjs';

async function load(root) {
  const entry = name => import(pathToFileURL(resolve(root, 'src', name + '.js')));
  return { ...await entry('v5/host-rpc'), ...await entry('client-ls/transcript-and-trajectory'),
    ...await entry('client-ls/conversation-archiver'), ...await entry('runtime-error-telemetry') };
}
const current = await load(process.env.AFTER_SESSION91 || resolve(import.meta.dirname, '../.runtime-ts'));
const previous = process.env.BEFORE91 ? await load(process.env.BEFORE91) : null;
const synthetic = async () => Response.json({ workspaceInfos: [] });
// Warm up the synthetic transport outside both measurements.
await (await synthetic()).text();
const round = n => +n.toFixed(3);
function fixture(t) {
  const home = fs.mkdtempSync(join(tmpdir(),'session91-'));
  assert.notEqual(home, homedir());
  t.after(() => fs.promises.rm(home, {recursive:true,force:true,maxRetries:3}));
  return home;
}
function daemon(home, port=7351) {
  const dir = join(home,'.gemini','antigravity','daemon');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(join(dir,'hub_'+port+'.json'),JSON.stringify({lsVersion:'2.41.0'}));
}
function userPath(home) { return join(home,'.gemini','users'); }
async function meter(t, api, homeDir, mode, baseline) {
  const target = userPath(homeDir);
  const here = file => typeof file==='string' && file.startsWith(homeDir);
  const delay = mode==='slow' ? 240 : 0;
  const concurrency = mode==='parallel' ? 48 : 1;
  const trace = {mode, baseline, concurrency, isMainThread, threadId, sync:0, async:0, targets:0, maxSyncMs:0, errors:{}};
  function mark() {
    trace.targets++;
    trace.stack ??= new Error().stack.split('\n').slice(2,10).map(line=>line.trim().split(' (')[0].replace(/file:.*\//,''));
  }
  for (const key of ['readdirSync','statSync','existsSync','lstatSync','openSync','readFileSync','realpathSync']) {
    const original=fs[key];
    const track=operation=>function(path,...args) {
      if (!here(path)) return operation(path,...args);
      trace.sync++;
      const start=performance.now();
      try {
        if(key==='readdirSync' && path===target) {
          mark();
          if(delay) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delay);
        }
        return operation(path,...args);
      } catch(error) {
        trace.errors[error.code]=(trace.errors[error.code]||0)+1;
        throw error;
      } finally {trace.maxSyncMs=Math.max(trace.maxSyncMs,performance.now()-start);}
    };
    if(original.native)t.mock.method(original,'native',track(original.native));
    t.mock.method(fs,key,track(original));
  }
  const list=fs.promises.readdir;
  t.mock.method(fs.promises,'readdir',async function(path,...args){
    if(here(path)) trace.async++;
    if(path===target) {
      mark();
      if(delay) await pause(delay);
    }
    try {return await list(path,...args);}
    catch(error) {trace.errors[error.code]=(trace.errors[error.code]||0)+1;throw error;}
  });
  syncBuiltinESMExports();
  const lag=monitorEventLoopDelay({resolution:5});
  let heartbeats=0, clock;
  try {
    const host=api.createHostRpc();
    lag.enable();
    await pause(240);
    clock=setInterval(()=>heartbeats++,5);
    const start=performance.now();
    const results=await Promise.all(Array.from({length:concurrency},()=>host.discoverClientLanguageServer({homeDir,fetchImpl:synthetic,force:true})));
    trace.durationMs=round(performance.now()-start);
    trace.heartbeats=heartbeats;
    clearInterval(clock);
    await pause(240);
    for(const result of results) assert.deepEqual(result,{address:'127.0.0.1:7351',source:'injected-transport',lsVersion:'2.41.0'});
    trace.lagP95ms=round(lag.percentile(95)/1e6);
    trace.lagP99ms=round(lag.percentile(99)/1e6);
    trace.lagMaxMs=round(lag.max/1e6);
    trace.maxSyncMs=round(trace.maxSyncMs);
    const sample={...trace,event:'sample',seq:1,elapsedMs:trace.durationMs,rssMiB:process.memoryUsage().rss/1048576,handles:process.getActiveResourcesInfo().length,
      timers:process.getActiveResourcesInfo().filter(key=>key==='Timeout').length,workers:0,pluginHosts:0,replyP95ms:trace.durationMs,
      io:{calls:trace.sync,slow:Number(trace.maxSyncMs>5),failures:Object.values(trace.errors).reduce((sum,n)=>sum+n,0),overflow:0,maxMs:trace.maxSyncMs,top:[]}};
    const report=summarize([{event:'start',seconds:1,interval:1,samples:concurrency},sample].map(item=>JSON.stringify(item)).join('\n'));
    trace.overBudget=report.overBudget;
    console.log('session91',JSON.stringify(trace));
    assert.equal(trace.targets,1);
    if(baseline) {
      assert.ok(trace.sync>0);
      if(delay) assert.ok(trace.maxSyncMs>=200 && trace.heartbeats===0);
    } else {
      assert.equal(trace.sync,0);
      if(delay) assert.ok(trace.heartbeats>=5);
      assert.equal(trace.overBudget,0);
    }
  } finally {
    clearInterval(clock);
    lag.disable();
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
}
for(const mode of ['normal','parallel','slow']) test('profile discovery main-thread budget '+mode,async t=>{
  const home=fixture(t);
  daemon(join(userPath(home),'alpha'));
  const dir=join(home,'.gemini','antigravity','daemon');
  fs.mkdirSync(dir,{recursive:true});
  for(let i=0;i<512;i++)fs.writeFileSync(join(dir,'ignored-'+i),'');
  if(previous)await meter(t,previous,home,mode,true);
  await meter(t,current,home,mode,false);
});
test('missing roots, denied enumeration, retry, profile and account switch',async t=>{
  const a=fixture(t), b=fixture(t);
  const host=current.createHostRpc();
  const lookup=async homeDir=>(await host.discoverClientLanguageServer({homeDir,fetchImpl:synthetic}))?.address;
  assert.match(await lookup(a),/\.invalid$/);
  daemon(join(userPath(a),'alpha'),7301);
  daemon(join(userPath(b),'beta'),7302);
  const list=fs.promises.readdir;
  let denied=false;
  t.mock.method(fs.promises,'readdir',async(path,...args)=>{
    if(!denied&&path===userPath(a)){denied=true;throw Object.assign(new Error('fixture'),{code:'EACCES'});}
    return list(path,...args);
  });
  assert.match(await lookup(a),/\.invalid$/);
  assert.ok(denied);
  const errors=current.getFallbackReasons();
  assert.equal(errors['client-ls.transcript-and-trajectory:lookup:resolveGeminiRootDirs.readdir'].category,'EACCES');
  assert.equal(JSON.stringify(errors).includes(a),false);
  assert.deepEqual(await Promise.all([lookup(a),lookup(b)]),['127.0.0.1:7301','127.0.0.1:7302']);
  assert.equal(await lookup(a),'127.0.0.1:7301');
  assert.deepEqual(await current.resolveGeminiRootDirsAsync(a),current.resolveGeminiRootDirs(a));
});
test('revocation during discovery prevents a late archive or workspace request',async t=>{
  const homeDir=fixture(t);
  daemon(join(userPath(homeDir),'alpha'));
  const host=current.createHostRpc();
  const archiver=current.createClientConversationArchiver(host);
  let calls=0, revoked=false;
  const list=fs.promises.readdir;
  t.mock.method(fs.promises,'readdir',async(path,...args)=>{
    if(path===userPath(homeDir)){host.setClientLsHost(null);revoked=true;}
    return list(path,...args);
  });
  const fetchImpl=async()=>{calls++;return synthetic()};
  assert.equal(await archiver.archiveClientConversationQuietly('session',{homeDir,fetchImpl}),false);
  assert.ok(revoked);
  assert.equal(calls,0);
});
test('archive requires an idle conversation, transcript cancellation does not poison the next poll',async t=>{
  const homeDir=fixture(t);
  const profile=join(userPath(homeDir),'alpha');
  daemon(profile);
  const dir=join(profile,'.gemini','antigravity','brain','session','.system_generated','logs');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(join(dir,'transcript.jsonl'),'{"step_index":1,"content":"synthetic"}\n');
  let stopped=false;
  const read=current.readPollingTranscript('session',homeDir,()=>stopped);
  stopped=true;
  assert.equal(await read,null);
  assert.equal((await current.readPollingTranscript('session',homeDir,()=>false)).entries[0].content,'synthetic');
  const log=[];
  let idle=false;
  const fetchImpl=async url=>{
    const rpc=url.split('/').at(-1);
    log.push(rpc);
    if(rpc==='GetWorkspaceInfos')return synthetic();
    if(rpc==='GetConversation')return Response.json({state:{runState:idle?'RUN_STATE_IDLE':'RUN_STATE_RUNNING'}});
    return Response.json({ok:true});
  };
  const archiver=current.createClientConversationArchiver(current.createHostRpc());
  const run=()=>archiver.archiveClientConversationQuietly('session',{homeDir,fetchImpl});
  assert.equal(await run(),false);
  idle=true;
  assert.equal(await run(),true);
  assert.deepEqual(log,['GetWorkspaceInfos','GetConversation','GetConversation','UpdateConversation']);
});


test('account override is isolated even for full transcripts with identical session IDs',async t=>{
  const home=fixture(t);
  t.mock.method(os,'homedir',()=>home);
  const saved=process.env.ANTIGRAVITY_GEMINI_DIR;
  t.after(()=>{
    if(saved===undefined) delete process.env.ANTIGRAVITY_GEMINI_DIR;
    else process.env.ANTIGRAVITY_GEMINI_DIR=saved;
  });
  for(const account of ['first','second']){
    const base=join(home,account);
    process.env.ANTIGRAVITY_GEMINI_DIR=base;
    const dir=join(base,'antigravity','brain','same','.system_generated','logs');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(join(dir,'transcript_full.jsonl'),JSON.stringify({step_index:1,content:account})+'\n');
    const state=await current.readPollingTranscript('same',home,()=>false);
    assert.equal(state.entries[0].content,account);
    assert.equal(current.readTranscriptEntries('same',home)[0].content,account);
    assert.deepEqual(await current.resolveGeminiRootDirsAsync(home,{existingPrimaryOnly:true}),[base]);
    assert.deepEqual(await current.resolveGeminiRootDirsAsync(home,{includeEnv:false}),[join(home,'.gemini')]);
  }
});

test('a replaced profile descriptor cannot supply a stale version for archival',async t=>{
  const homeDir=fixture(t);
  daemon(homeDir);
  const path=join(homeDir,'.gemini','antigravity','daemon','hub_7351.json');
  let replaced=false;
  const stat=fs.promises.lstat;
  t.mock.method(fs.promises,'lstat',async(file,...args)=>{
    const first=await stat(file,...args);
    if(file===path && !replaced){
      replaced=true;
      await fs.promises.rename(path,path+'.previous');
      await fs.promises.writeFile(path,JSON.stringify({lsVersion:'2.38.1'}));
    }
    return first;
  });
  const endpoint=await current.createHostRpc().discoverClientLanguageServer({homeDir,fetchImpl:synthetic});
  assert.ok(replaced);
  assert.equal(endpoint?.address,'127.0.0.1:7351');
  assert.equal(endpoint.lsVersion,undefined);
});
test('a cached secondary full transcript yields to a newly available primary',async t=>{
  const home=fixture(t);
  function write(base,label){
    const dir=join(base,'.gemini','antigravity','brain','same','.system_generated','logs');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(join(dir,'transcript_full.jsonl'),JSON.stringify({step_index:1,content:label})+'\n');
  }
  const poll=async()=> (await current.readPollingTranscript('same',home,()=>false)).entries[0].content;
  write(join(userPath(home),'nested'),'second');
  assert.equal(await poll(),'second');
  write(home,'first');
  await pause(300);
  assert.equal(await poll(),'first');
});

test('an unreachable labelled client has a cooldown, force and a different home bypass it',async t=>{
  const homeDir=fixture(t), other=fixture(t), host=current.createHostRpc();
  daemon(homeDir,7310);
  daemon(other,7311);
  const calls=[];
  const fetchImpl=async url=>{calls.push(new URL(url).port);throw Error('synthetic offline');};
  const lookup=(home,force)=>host.discoverClientLanguageServer({homeDir:home,fetchImpl,force});
  assert.equal(await lookup(homeDir,true),null);
  assert.equal(await lookup(homeDir,false),null);
  assert.deepEqual(calls,['7310']);
  assert.equal(await lookup(homeDir,true),null);
  assert.equal(await lookup(other,false),null);
  assert.deepEqual(calls,['7310','7310','7311']);
});

test('bare descriptor has an immediate no-disk baseline, background retries never stall a live trajectory',async t=>{
  const root=process.env.AFTER_SESSION91 || resolve(import.meta.dirname,'../.runtime-ts');
  const {readBaseline}=await import(pathToFileURL(resolve(root,'src/v5/client-turn-session.js')));
  const {createTranscript}=await import(pathToFileURL(resolve(root,'src/v5/client-turn-transcript.js')));
  const homeDir=fixture(t);
  const endpoint={address:'127.0.0.1:7331'};
  let active=true, started=false, checks=0;
  const input={homeDir,session:{endpoint,convId:'no-disk'},endpointOverride:endpoint,
    lifecycle:{active:()=>active},metrics:{},stateDir:'',output:{},
    callClientLsRpc:async()=>{started=true;return {trajectory:{steps:[]}};}};
  const before=setImmediate(()=>{active=false});
  try {
    await readBaseline(input);
    assert.equal(started,true);
    assert.ok(input.session.missingTranscriptRoot);
  } finally {clearImmediate(before);}
  const original=fs.promises.stat;
  const hold=Promise.withResolvers();
  t.mock.method(fs.promises,'stat',async(path,...args)=>{
    if(path===join(homeDir,'.gemini')){checks++;await hold.promise;}
    return original(path,...args);
  });
  const turn=createTranscript(input);
  input.session.nextRootCheck=0;
  const live=turn.prepareAvailableSteps(false);
  let forcedDone=false;
  const forced=turn.prepareAvailableSteps(true).then(consume=>{forcedDone=true;return consume;});
  try {
    const available=await Promise.race([live,new Promise(resolve=>setImmediate(()=>resolve(null)))]);
    assert.equal(typeof available,'function');
    assert.equal(checks,1);
    assert.equal(forcedDone,false);
  } finally {active=false;hold.resolve();}
  assert.equal((await forced)(),false);
  assert.equal(checks,1);
});

test('a discovered host uses async primary checks and respects cancellation before its baseline RPC',async t=>{
  const root=process.env.AFTER_SESSION91 || resolve(import.meta.dirname,'../.runtime-ts');
  const {readBaseline}=await import(pathToFileURL(resolve(root,'src/v5/client-turn-session.js')));
  const homeDir=fixture(t);
  const endpoint={address:'127.0.0.1:7332',source:'explicit-host'};
  let checks=0, active=true, calls=0;
  const stat=fs.promises.stat;
  t.mock.method(fs.promises,'stat',async(path,...args)=>{
    if(path===join(homeDir,'.gemini')){checks++;active=false;}
    return stat(path,...args);
  });
  const result=await readBaseline({homeDir,session:{endpoint,convId:'discovered'},endpointOverride:endpoint,
    lifecycle:{active:()=>active},metrics:{},stateDir:'',callClientLsRpc:async()=>{calls++;return {};}});
  assert.ok(result.aborted);
  assert.equal(checks,1);
  assert.equal(calls,0);
});
