import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSlangRuntime} from '../.runtime-ts/src/bridge/slang-runtime.js';
import {createSlangResearch} from '../.runtime-ts/src/bridge/v5-media-slang.js';

test('scope changes wait for each complete research turn, even if reply precedes prompt acceptance',async()=>{
  const items=['group:101','group:202'].map(scope=>({scope,id:scope,content:'合成词',count:4}));
  const pending=new Map(), trace=[], active=new Set();
  const research=createSlangResearch({
    cfg:{},log(){},getDshReady:()=>true,getSlangEntries:()=>items,saveSlangStore(){},
    slangResearchingIds:active,ensureSlangLearnerSession:async scope=>{trace.push('ensure '+scope);return scope;},
    waitLearnerTurn(id){
      const pendingReply=Promise.withResolvers();
      pending.set(id,pendingReply);
      queueMicrotask(()=>pendingReply.reject(Error('missed early reply')));
      return pendingReply.promise;
    },
    api:{sessions:{async prompt({sessionId}){
      trace.push('prompt '+sessionId);
      pending.get(sessionId)?.resolve(JSON.stringify([{content:'合成词',confirmed:true,meaning:sessionId}]));
      return {result:{ok:true}};
    }}},
  });
  await research(items);
  assert.deepEqual(trace,['ensure group:101','prompt group:101','ensure group:202','prompt group:202']);
  assert.deepEqual(items.map(x=>x.meaning),['group:101','group:202']);
  assert.equal(active.size,0);
});

test('rejected or failed research prompt cancels only its own turn waiter',async()=>{
  for(const failure of ['reject','throw']){
    const active=new Set();
    let removed=0;
    const research=createSlangResearch({
      cfg:{},log(){},getDshReady:()=>true,slangResearchingIds:active,
      ensureSlangLearnerSession:async()=> 's',
      waitLearnerTurn(){
        const deferred=Promise.withResolvers();
        return Object.assign(deferred.promise,{cancel:()=>{removed++;deferred.reject(Error('cancelled'));}});
      },
      api:{sessions:{async prompt(){
        if(failure==='throw')throw Error('synthetic');
        return {result:{ok:false,error:{code:'reject',message:'test'}}};
      }}},
    });
    await research([{scope:'group:101',id:'one',content:'synthetic'}]);
    assert.equal(removed,1);
    assert.equal(active.size,0);
  }
});

test('extraction receives immediate result and frees waiter on refusal',async t=>{
  const root=await mkdtemp(join(tmpdir(),'slang94-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const scope='group:101', waiters=new Map(), windows=new Map();
  const observed=[];
  let refuse=true;
  const api={events:{follow(){}},sessions:{async prompt({sessionId}){
    const row=waiters.get(sessionId)?.shift();
    observed.push(!!row);
    if(!row)throw Error('no waiter');
    if(refuse){
      waiters.get(sessionId).push(row);
      return {result:{ok:false,error:{code:'reject',message:'test'}}};
    }
    clearTimeout(row.timer);
    waiters.delete(sessionId);
    row.resolve('[]');
    return {result:{ok:true}};
  }}};
  const runtime=createSlangRuntime({
    STATE_DIR:root,SLANG_SESSION_FILE:join(root,'learner.json'),getDshReady:()=>true,
    getCfg:()=>({slang:{enabled:true,extractMinMessages:3}}),getApi:()=>api,getIsAgyBackend:()=>false,
    readJsonSafe:()=>({scope,preset:'safe',sessionId:'s'}),resolvePresetName:()=>'safe',
    getSlangLearnerSessionId:()=> 's',setSlangLearnerSessionId(){},getSlangEntries:()=>[],
    learnerSessions:new Set(),learnerWaiters:waiters,learnerCollectors:new Map(),slangWindows:windows,
    canonicalV2Key:k=>k,log(){},
  });
  windows.set(scope,Array.from({length:100},()=>({text:'合成消息'})));
  await runtime.runSlangExtraction(scope);
  assert.equal(waiters.size,0);
  assert.equal(windows.get(scope).length,100);
  refuse=false;
  await runtime.runSlangExtraction(scope);
  assert.deepEqual(observed,[true,true]);
  assert.equal(waiters.size,0);
  assert.equal(windows.get(scope).length,0);
});
