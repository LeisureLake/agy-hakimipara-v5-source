import test from 'node:test';
import assert from 'node:assert/strict';
import {handleFastSilentOrLookupEnvelope} from '../.runtime-ts/src/bridge/v5-mux-lookup.js';
import {PendingWakes} from '../.runtime-ts/src/v5/wake-ownership.js';
import {setImmediate as tick} from 'node:timers/promises';

for (const scenario of ['reject','throw','refuse','replaced','success']) test('lookup continuation lease '+scenario, async()=>{
  const key='group:12345',set=()=>new Set(), pendingWakeKeys=new PendingWakes([key]);
  let cleared=0,disarmed=0;
  const ports={pendingWakeKeys,hostLookupUsedKeys:set(),getSocialV2:()=>({}),getCfg:()=>({}),activeTurnReadOnlyLeases:new Map([[key,{expiresAt:1}]]),
    runAsyncHostLookupForSession:async()=>({continuationPrompt:'test'}),canonicalV2Key:k=>k,v2SessionAllowed:()=>true,
    armPendingWakeLease:()=>{},disarmPendingWakeLease:()=>disarmed++,clearPendingRoamCover:()=>cleared++, log:()=>{},
    deliverPrompt:()=>{
      if(scenario==='reject')return Promise.reject(Error('offline'));
      if(scenario==='throw')throw Error('offline');
      if(scenario==='replaced')pendingWakeKeys.add(key);
      return Promise.resolve({ok:scenario==='success'});
    }};
  const event={key,fastEnv:{kind:'lookup'},stFast:{},frame:{sessionId:'x'},v2TurnStartAt:set(),collectors:set(),
    turnLeaseNoted:set(),sendToolSucceededSessions:set(),pendingSendToolCalls:set(),toolCallNames:set()};
  await handleFastSilentOrLookupEnvelope(ports,event);
  await tick();
  const keep=['replaced','success'].includes(scenario);
  assert.equal(pendingWakeKeys.has(key),keep);
  assert.equal(ports.hostLookupUsedKeys.has(key),keep);
  assert.equal(ports.activeTurnReadOnlyLeases.has(key),keep);
  assert.equal(cleared,keep?0:1);
  assert.equal(disarmed,cleared);
});

import {createSqliteMemoryEngine} from '../.runtime-ts/src/memory-sqlite.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSemanticAuxClient,normalizeSemanticAuxConfig,maskSemanticAuxConfig} from '../.runtime-ts/src/semantic-backend.js';

test('member batches retain own messages, isolate groups, stop before failed page, resume and reset',async t=>{
 const stateDir=await mkdtemp(join(tmpdir(),'member90-'));
 const mem=createSqliteMemoryEngine({stateDir,log:()=>{}});
 t.after(async()=>{mem.close();await rm(stateDir,{recursive:true,force:true})});
 const ids={groupId:'90001',userId:'70001'};
 for(let i=1;i<=135;i++){
  mem.recordEvent({...ids,scope:'qq:group:90001',nickname:'A',text:'山中摄影 '+i,ts:Date.now()+i});
  mem.recordEvent({...ids,scope:'qq:group:90002',groupId:'90002',nickname:'B',text:'不应跨群 '+i,ts:Date.now()+i});
 }
 const counts=[];
 const run=opts=>mem.consolidateMemberAsync({...ids,drainAllBatches:true,...opts});
 const llmConsolidate=async ({messages,dialogueEvents})=>{
   assert.equal(dialogueEvents.some(e=>e.text.includes('不应跨群')),false);
   counts.push(messages.length);
   return {summary:'喜欢摄影 '+messages.at(-1).text,tags:['摄影']};
 };
 const progress=[];
 const first=await run({onProgress:r=>progress.push(r),llmConsolidate:args=>{if(counts.length===1)throw Error('offline'); return llmConsolidate(args)}});
 assert.equal(first.totalProcessedEvents,60);
 assert.equal(progress[0].remaining,75);
 assert.equal(mem.listStaleProfilesForConsolidation().find(p=>p.groupId==='90001').pendingCount,75);
 const last=await run({llmConsolidate});
 assert.equal(last.totalProcessedEvents,75);
 assert.deepEqual(counts,[60,60,15]);
 const reset=await run({resetWatermark:true,forceOverwrite:true,llmConsolidate});
 assert.equal(reset.totalProcessedEvents,135);
 assert.deepEqual(counts,[60,60,15,60,60,15]);
});

test('dedicated memory channel uses separate credential, rejects redirect, fallback can be disabled',async()=>{
 const normal=normalizeSemanticAuxConfig();
 assert.equal(normal.autoMemberConsolidateEnabled,false);
 assert.equal(normal.memoryModelBackend,'inherit');
 const cfg=normalizeSemanticAuxConfig({enabled:true,memoryModelBackend:'openai-compatible',
   memoryOpenaiBaseUrl:'https://memory.invalid/v1',memoryOpenaiModel:'memory',memoryOpenaiApiKey:'synthetic-only'});
 assert.equal('memoryOpenaiApiKey' in maskSemanticAuxConfig(cfg),false);
 assert.equal(normalizeSemanticAuxConfig({memoryOpenaiBaseUrl:'https://other.invalid'},cfg).memoryOpenaiApiKey,'');
 let fallback=0, primary=0;
 const api=createSemanticAuxClient({getConfig:()=>cfg,
   antigravityChatFn:async()=>{fallback++;return JSON.stringify({jokes:[{content:'山中摄影'}]})},
   fetchImpl:async(url,init)=>{primary++;assert.equal(new Headers(init.headers).get('Authorization'),'Bearer synthetic-only');assert.equal(init.redirect,'manual');return new Response('',{status:429})}
 });
 const out=await api.consolidateMemberProfileWithLlm({messages:['山中摄影']});
 assert.deepEqual(out.jokes,['山中摄影']);
 assert.equal(fallback,1);
 cfg.memoryModelFallbackToDefault=false;
 await assert.rejects(api.consolidateEventsWithLlm({events:[{text:'test'}]}));
 assert.equal(primary,2);assert.equal(fallback,1);
});

import {createRuntimeDb} from '../.runtime-ts/src/runtime-db.js';
import {queueNightlyMembers,runQueuedMember} from '../.runtime-ts/src/bridge/v5-companion-jobs.js';
test('nightly queue filters active groups, renews ownership, resumes and checks revocation',async t=>{
 const stateDir=await mkdtemp(join(tmpdir(),'night90-'));
 const db=createRuntimeDb({stateDir,log:()=>{}});
 t.after(async()=>{db.close();await rm(stateDir,{recursive:true,force:true})});
 const now=Date.now();
 const sc={enabled:true,autoMemberConsolidateEnabled:false,autoMemberConsolidateMaxMembers:1};
 const rows=['private','wechat:private','10000','10001','10002'].map((groupId,i)=>({
   groupId,userId:'43210',profileGen:'a',lastSeenAt:i===2?now-4*86400000:now,pendingCount:99-i}));
 let processed=0;
 const ports={runtimeDb:db,getCfg:()=>({semanticAux:sc}),getSemanticAux:()=>({}),sqliteMemory:{
  listStaleProfilesForConsolidation:()=>rows,consolidateMemberAsync:async opts=>{
    assert.equal(opts.groupId,'10001');assert.equal(opts.expectedProfileGen,'a');assert.equal(opts.maxBatches,1);
    processed++;
    return {ok:true,mode:'llm',processedGroupEvents:60,pendingGroupEvents:36,addedFacts:['do not persist']};
  }
 }};
 assert.equal(queueNightlyMembers(ports,'day',now),0);
 sc.autoMemberConsolidateEnabled=true;
 assert.equal(queueNightlyMembers(ports,'day',now),1);
 queueNightlyMembers(ports,'day',now);
 const task=db.claimNextTask();
 assert.equal(db.claimNextTask(),null);
 assert.equal(db.heartbeatTask(task,now+200000),true);
 assert.equal(db.recoverStaleRunningTasks({nowMs:now+210000}),0);
 assert.equal(await runQueuedMember(ports,task),null);
 assert.equal(db.heartbeatTask(task),false);
 const next=db.claimNextTask({nowMs:now+250000});
 assert.equal(next.id,task.id);assert.equal(next.payload.maxBatches,9);
 sc.autoMemberConsolidateEnabled=false;
 assert.equal((await runQueuedMember(ports,next)).mode,'disabled');
 assert.equal(processed,1);
});

import {postMemoryV2MemberConsolidate,memberJobStatus} from '../.runtime-ts/src/v5/memory-edits.js';
import {createSemanticTraceWriter} from '../.runtime-ts/src/bridge/aux-runtime-wiring.js';
import {readFile} from 'node:fs/promises';

test('background profile job deduplicates, reports progress without content, and isolates SQLite stores',async()=>{
 let release,reply;
 const wait=new Promise(r=>{release=r});
 const store={consolidateMemberAsync:async options=>{
   assert.equal(options.drainAllBatches,true);
   options.onProgress({totalProcessedEvents:60,batchesProcessed:1,remaining:1});
   await wait;
   return {ok:true,totalProcessedEvents:61,batchesProcessed:2,remaining:0,mode:'llm',addedFacts:['hidden']};
 }};
 const sendJson=row=>{reply=row};
 const start=()=>postMemoryV2MemberConsolidate({sqliteMemory:store,readBody:async()=>({groupId:'12345',userId:'23456',background:true}),
   cfg:{},restorePrivateFriend:()=>'',sendJson});
 await start();
 const id=reply.taskId;
 await start();assert.equal(reply.deduplicated,true);assert.equal(reply.taskId,id);
 memberJobStatus({},id,sendJson);assert.equal(reply.ok,false);
 memberJobStatus(store,id,sendJson);assert.equal(reply.remaining,1);
 release();await new Promise(setImmediate);
 memberJobStatus(store,id,sendJson);
 assert.equal(reply.status,'completed');assert.equal(reply.totalProcessedEvents,61);
 assert.equal(JSON.stringify(reply).includes('hidden'),false);
});

test('trace writer bounds and redacts profile observations',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'trace90-'));
 t.after(async()=>rm(dir,{recursive:true,force:true}));
 const write=createSemanticTraceWriter(dir);
 await Promise.all(Array.from({length:83},(_,i)=>write({taskKind:'member_consolidate',backend:'hidden',userPrompt:'hidden',latencyMs:i,ok:true})));
 const content=await readFile(join(dir,'semantic-aux-traces.jsonl'),'utf8');
 assert.equal(content.includes('hidden'),false);
 const rows=content.trim().split('\n').map(line=>JSON.parse(line));
 assert.equal(rows.length,80);assert.equal(rows[0].latencyMs,3);
});
