import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {postSocialV2SlangSubmit} from '../.runtime-ts/src/v5/inspect-slang.js';
import {createSlangRuntime} from '../.runtime-ts/src/bridge/slang-runtime.js';
import {createSlangEntry,saveSlang,loadSlang,capSlangEntries} from '../.runtime-ts/src/slang-learner.js';

const sandbox=t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'slang111-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));
 return join(root,'words.json');
};
test('#380 autoConfirm never forces research after one appearance',async()=>{
 for(const [thresholds,expected] of [[[2,5,10],2],[[3,6,12],3],[[1],1],[[],2],[[0,'bad'],2]]){
  const queue=[];
  const ctx={cfg:{slang:{autoConfirm:true,inferenceThresholds:thresholds}},slangEntries:[],
    maybeQueueSlangResearch:([e])=>queue.push(e.count),log(){},saveSlangStore(){},allowSlangSubmit:()=>true,
    publicSlangEntry:e=>e,canonicalV2Key:k=>k,redactKnownTokensOnly:t=>t,appendActivity(){}};
  for(let n=1;n<=expected;n++)await postSocialV2SlangSubmit({ctx,req:{headers:{}},
    readBody:async()=>({key:'group:101',content:'隔离测试词',isPublicMeme:true}),sendJson(){}});
  assert.deepEqual(queue,[expected]);
  assert.equal(ctx.slangEntries[0].scope,'group:101');
 }
});
test('#380 expiry is opt-in and excludes protected entries, including repeated and reviewed words',t=>{
 const file=sandbox(t);
 const entry=(content,days,extra={})=>({...createSlangEntry({content}),updatedAt:new Date(Date.now()-86400000*days).toISOString(),...extra});
 const ai=entry('old',22,{meaning:'旧',status:'confirmed'});
 const manual={...ai,content:'manual',source:'manual'};
 const keep=[manual,entry('new',2),entry('repeat',30,{count:2,lastInferenceCount:2}),
   entry('review',30,{meaning:'保留'}),entry('veto',30,{status:'rejected'}),entry('good',30,{goodCount:1}),
   {...ai,content:'call',kind:'call_response'}];
 const all=[...keep,ai,entry('empty',4),entry('attempted',1.2,{lastInferenceCount:1})];
 saveSlang(file,all);
 assert.equal(loadSlang(file).length,all.length);
 assert.deepEqual(capSlangEntries([{...ai,count:40},manual],1).entries,[manual]);
 saveSlang(file,all,{pruneStale:true});
 assert.deepEqual(loadSlang(file).map(e=>e.content),keep.map(e=>e.content));
});
test('#380 restored learner selects its model and leaves chat configuration unchanged',async t=>{
 const file=sandbox(t),calls=[];
 const runtime=createSlangRuntime({SLANG_SESSION_FILE:file,getApi:()=>({events:{follow(){}}}),
  getIsAgyBackend:()=>false,getCfg:()=>({slang:{learnerModel:'flash'}}),
  getSlangLearnerSessionId:()=>null,setSlangLearnerSessionId(){},learnerSessions:new Set(),
  readJsonSafe:()=>({sessionId:'s',preset:'safe',scope:'group:101',learnerModel:'flash'}),
  resolvePresetName:()=>'safe',ensureChatModel:(...args)=>{calls.push(args);return 'applied';}});
 await runtime.ensureSlangLearnerSession('group:101');
 assert.deepEqual(calls,[['s','','flash']]);
 runtime.invalidateSlangLearnerSession();
});
test('#380 damaged store is never pruned, failed saves clean only temporary files',t=>{
 const file=sandbox(t);
 for(let i=0;i<3;i++){
  const f=file+'.corrupt-'+i;
  fs.writeFileSync(f,'bad');fs.utimesSync(f,new Date(0),new Date(0));
 }
 fs.writeFileSync(file,'{');
 assert.throws(()=>loadSlang(file));
 const rename=fs.renameSync;
 try{fs.renameSync=()=>{throw Error('simulated')};assert.throws(()=>saveSlang(file,[]));}
 finally{fs.renameSync=rename;}
 assert.equal(fs.readFileSync(file,'utf8'),'{');
});
