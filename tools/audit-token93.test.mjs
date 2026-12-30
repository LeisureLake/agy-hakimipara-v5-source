import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {monitorEventLoopDelay} from 'node:perf_hooks';

async function load(root){
  const source=key=>import(pathToFileURL(resolve(root,'src',key+'.js')));
  return {...await source('client-ls/conversation-archiver'),...await source('v5/agy-client-sessions'),...await source('agy-client')};
}
const current=await load(process.env.RUNTIME93||'.runtime-ts');
const before=process.env.BEFORE93?await load(process.env.BEFORE93):null;
const line=n=>JSON.stringify({type:'PLANNER_RESPONSE',input_tokens:n-5,cache_read_tokens:5})+'\n';
function home(t,n=90000,cid='abc'){
 const root=fs.mkdtempSync(join(tmpdir(),'probe93-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:4}));
 const file=join(root,'.gemini','antigravity','brain',cid,'.system_generated','logs','transcript.jsonl');
 fs.mkdirSync(join(file,'..'),{recursive:true});
 fs.writeFileSync(file,'x'.repeat(32768)+'\n'+line(n)+'{broken');
 const stateFile=join(root,'state.json');
 fs.writeFileSync(stateFile,JSON.stringify({sessions:{a:{conversationId:cid,lastPromptTokens:0}}}));
 return {file,root,stateFile,workspaceDir:root,homeDir:root,contextGuard:{enabled:true,maxContextTokens:80000}};
}
async function measure(t,api,stage,mode,delay){
 const cfg=home(t),dir=join(cfg.root,'.gemini','users');
 let sync=0,asyncReads=0,beats=0,during=0;
 for(const k of ['readdirSync','existsSync','openSync','statSync']){
   const fn=fs[k];
   t.mock.method(fs,k,function(p,...args){
     if(p===dir||p===cfg.file)sync++;
     if(p===dir&&k==='readdirSync')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delay);
     return fn.call(this,p,...args);
   });
 }
 const list=fs.promises.readdir;
 t.mock.method(fs.promises,'readdir',async function(p,...args){
   if(p===dir){
     asyncReads++;
     const start=beats;
     if(delay)await wait(delay);
     during=beats-start;
   }
   return list.call(this,p,...args);
 });
 const lag=monitorEventLoopDelay({resolution:5});
 const clock=setInterval(()=>beats++,5);
 lag.enable();
 try{
  await wait(200);
  const start=performance.now();
  let tokens,rotate;
  if(mode==='probe') tokens=await (stage==='old'?api.probeTranscriptLastPromptTokens:api.probeTranscriptLastPromptTokensAsync)('abc',cfg.root);
  else {
   const host=new api.AgyApiClient(cfg);
   if(stage==='new') {
     if(mode==='rotate')await host.sessions.create({sessionId:'a'});
     else await host.preparePromptTokens(mode==='stats'?'a':undefined);
   }
   if(mode==='rotate')assert.equal(host.willRotateOnNextTurn('a').willRotate,true);
   const stats=host.getSessionContextStats('a');
   assert.equal(stats instanceof Promise,false);
   tokens=stats.lastPromptTokens;
   rotate=host.willRotateOnNextTurn('a').willRotate;
   assert.equal(rotate,true);
  }
  const elapsed=performance.now()-start;
  await wait(240);
  const [p95,p99,max]=[lag.percentile(95),lag.percentile(99),lag.max].map(x=>+(x/1e6).toFixed(3));
  console.log(JSON.stringify({stage,mode,delay,sync,asyncReads,during,tokens,rotate,elapsed,p95,p99,max}));
  assert.equal(tokens,90000);
  if(stage==='old')assert.ok(sync>0&&(!delay||max>=200));
  else {
   assert.equal(sync,0);assert.equal(asyncReads,1);
   if(delay)assert.ok(during>=5);
   assert.ok(p95<=20&&p99<=50&&max<=100);
  }
 }finally{clearInterval(clock);lag.disable();t.mock.restoreAll();}
}
for(const mode of ['probe','restore','stats','rotate'])for(const delay of [0,240])test(mode+' token fallback '+delay,async t=>{
 if(before)await measure(t,before,'old',mode,delay);
 await measure(t,current,'new',mode,delay);
});

test('cold stats and rotation join one read, valid counters and compacted sessions do not read',async t=>{
 const cfg=home(t,80000);
 const client=new current.AgyApiClient(cfg);
 const s=client._sessions.get('a');
 const open=fs.promises.open;
 let opens=0;
 t.mock.method(fs.promises,'open',async function(file,...args){
   if(file===cfg.file)opens++;
   return open.call(this,file,...args);
 });
 await Promise.all(Array.from({length:40},()=>client.preparePromptTokens('a')));
 assert.equal(opens,1);
 assert.equal(client.getSessionContextStats('a').lastPromptTokens,80000);
 assert.equal(client.willRotateOnNextTurn('a').willRotate,true);
 s.lastPromptTokens=79999;
 await client.preparePromptTokens('a');
 assert.equal(client.willRotateOnNextTurn('a').willRotate,false);
 s.lastPromptTokens=0;s.lastPrivateCompactAt=Date.now();
 await client.preparePromptTokens();
 assert.equal(client.getSessionContextStats('a').lastPromptTokens,0);
 assert.equal(client.willRotateOnNextTurn('a').willRotate,false);
 s.lastPrivateCompactAt=0;client._hasCustomSpawn=true;
 await client.preparePromptTokens('a');
 client._hasCustomSpawn=false;s.conversationId='ext-abc';
 await client.preparePromptTokens('a');
 assert.equal(opens,1);
});
test('unavailable tail can recover, same ID across homes stays separate, no stale results',async t=>{
 const a=home(t),b=home(t,1234);
 const client=new current.AgyApiClient(a), other=new current.AgyApiClient(b);
 const s=client._sessions.get('a');
 fs.unlinkSync(a.file);
 await client.preparePromptTokens('a');
 assert.equal(s.lastPromptTokens,0);
 fs.writeFileSync(a.file,'{broken');
 await client.preparePromptTokens('a');
 assert.equal(s.lastPromptTokens,0);
 fs.writeFileSync(a.file,line(90000));
 const open=fs.promises.open;
 const denial=t.mock.method(fs.promises,'open',async function(p,...args){
   if(p===a.file)throw Object.assign(Error('fixture'),{code:'EACCES'});
   return open.call(this,p,...args);
 });
 await client.preparePromptTokens('a');
 denial.mock.restore();
 assert.equal(s.lastPromptTokens,0);
 for (const mutate of [()=>s.turnSeq++,()=>s.conversationId='changed',()=>client._homeDir=b.root,
                       ()=>s.lastPrivateCompactAt=123,()=>client._sessions.delete('a'),()=>client.stopSessionWork('a')]){
   const task=client.preparePromptTokens('a');
   await mutate();
   await task;
   assert.equal(s.lastPromptTokens,0);
   client._homeDir=a.root;client._sessions.set('a',s);s.conversationId='abc';s.lastPrivateCompactAt=0;
 }
 await Promise.all([client.preparePromptTokens(),other.preparePromptTokens()]);
 assert.equal(s.lastPromptTokens,90000);
 assert.equal(other.getSessionContextStats('a').lastPromptTokens,1234);
});
test('bounded restoration, 24 KiB limit, replacement retry and close',async t=>{
 const cfg=home(t);
 const client=new current.AgyApiClient(cfg);
 const original=client._sessions.get('a');
 for(let i=0;i<16;i++)client._sessions.set('b'+i,{...original,sessionId:'b'+i});
 const open=fs.promises.open;
 let active=0,peak=0,total=0,closed=0;
 t.mock.method(fs.promises,'open',async function(p,...args){
  const fd=await open.call(this,p,...args);
  if(p!==cfg.file)return fd;
  total++;
  peak=Math.max(peak,++active);
  const close=fd.close.bind(fd),read=fd.read.bind(fd);
  fd.close=async()=>{await close();closed++;active--;};
  fd.read=async(...argv)=>{
    assert.ok(argv[2]<=24576);
    const res=await read(...argv);
    if(total===1)fs.writeFileSync(p,line(1234));
    return res;
  };
  return fd;
 });
 await client.preparePromptTokens('a');
 assert.equal(original.lastPromptTokens,1234);
 assert.equal(total,2);
 const listing=t.mock.method(fs.promises,'readdir');
 await client.preparePromptTokens();
 assert.equal(listing.mock.calls.filter(c=>c.arguments[0]===join(cfg.root,'.gemini','users')).length,1);
 assert.ok(peak<=4);
 assert.equal(total,closed);
 for(const s of client._sessions.values())assert.equal(s.lastPromptTokens,1234);
});
for (const action of ['complete','cancel','switch','supersede']) test('client-ls missing usage: '+action,async t=>{
 const cfg=home(t);
 const events=[];
 let reads=0;
 const open=fs.promises.open;
 t.mock.method(fs.promises,'open',async function(p,...args){
  if(p===cfg.file && new Error().stack.includes('readStableTail')){
   reads++;
   if(action==='cancel')s.activeTurn.aborted=true;
   if(action==='switch')s.conversationId='different';
   if(action==='supersede')s.turnSeq++;
   await wait(5);
  }
  return open.call(this,p,...args);
 });
 const fetchImpl=async(url,init)=>{
  const method=url.split('/').pop();
  if(method==='GetWorkspaceInfos')return Response.json({workspaceInfos:[]});
  if(method==='GetCascadeModelConfigData')return Response.json({clientModelConfigs:[
   {label:'Flash',modelId:'flash',modelOrAlias:{model:'flash'}}]});
  if(method==='GetConversation')return Response.json({state:{runState:'RUN_STATE_IDLE'}});
  if(method==='GetCascadeTrajectory')return Response.json({trajectory:{cascadeId:'abc',steps:[
    {type:'CORTEX_STEP_TYPE_USER_INPUT',userInput:{text:'hello'}},
    {type:'CORTEX_STEP_TYPE_PLANNER_RESPONSE',status:'CORTEX_STEP_STATUS_DONE',plannerResponse:{response:'reply'}}]}});
  return Response.json({conversationId:'abc'});
 };
 const client=new current.AgyApiClient({...cfg,defaultModel:'flash',fetchImpl,turnTimeoutMs:5000});
 const s=client._sessions.get('a');
 client._emitSessionEvent=(_id,kind,event)=>events.push([kind,event]);
 await client._runTurnViaClientLs(s,{promptText:'hello',requestId:'req',silent:false});
 await client.flushStateAsync();
 assert.equal(reads,1);
 const status=events.find(e=>e[0]==='turn/end')?.[1]?.reason?.kind;
 assert.equal(status,action==='complete'?'completed':action==='supersede'?undefined:'aborted');
 assert.equal(s.lastPromptTokens,action==='complete'?90000:0);
});
test('manual compact prepares the selected cold session and rechecks its binding',async t=>{
 const {postContextGuardCompact}=await import(pathToFileURL(resolve(process.env.RUNTIME93||'.runtime-ts','src/v5/session-controls.js')));
 const cfg=home(t),client=new current.AgyApiClient(cfg), key='qq:group:123';
 const state={sessions:{[key]:'a'}};
 const invoke=async()=>{
   let result;
   await postContextGuardCompact({req:{headers:{}},isAgyBackend:true,api:client,state,cfg:{},
     ctx:{pendingCarryoverReasons:new Map()},log:()=>{},appendActivity:()=>{},
     readBody:async()=>({key,onlyOverThreshold:true}),sendJson:data=>{result=data}});
   return result;
 };
 const real=client.preparePromptTokens.bind(client);
 const seen=[];
 client.preparePromptTokens=async id=>{seen.push(id);await real(id);state.sessions[key]='replacement'};
 assert.equal((await invoke()).compactedCount,0);
 assert.equal(client.getSessionContextStats('a').lastPromptTokens,90000);
 assert.deepEqual(seen,['a']);
 state.sessions[key]='a';
 client.preparePromptTokens=real;
 client.rotateSessionConversation=id=>({rotated:id==='a',prevTokens:90000});
 assert.equal((await invoke()).compactedCount,1);
});
test('managed client never sync-probes sessions reloaded after startup; legacy cold readers remain immediate',async t=>{
 const cfg=home(t),client=new current.AgyApiClient(cfg);
 const legacy=new current.AgyApiClient(cfg);
 assert.equal(legacy.willRotateOnNextTurn('a').willRotate,true);
 assert.equal(legacy.getSessionContextStats('a').lastPromptTokens,90000);
 await client.preparePromptTokens();
 client._loadState();
 const list=fs.readdirSync;
 let sync=0;
 t.mock.method(fs,'readdirSync',function(p,...args){
   if(p===join(cfg.root,'.gemini','users'))sync++;
   return list.call(this,p,...args);
 });
 assert.equal(client.getSessionContextStats('a').lastPromptTokens,0);
 await client.sessions.create({sessionId:'a'});
 assert.equal(client.willRotateOnNextTurn('a').willRotate,true);
 assert.equal(sync,0);
});
