import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRuntimeDb } from '../.runtime-ts/src/runtime-db.js';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';
import { createMemoryV2Routes } from '../.runtime-ts/src/routes/memory-v2.js';
import { handleConsoleDoctorRoutes } from '../.runtime-ts/src/bridge/console-shell.js';
import { runQueuedMember, startSlowQueue } from '../.runtime-ts/src/bridge/v5-companion-jobs.js';

const target = {groupId:'90001', userId:'70001'};
const dedicated = {enabled:false, backend:'openai-compatible', openaiBaseUrl:'',
  memoryModelBackend:'antigravity', memoryAntigravityModel:'fixture'};

async function isolated(t, create = createRuntimeDb) {
  const stateDir = await mkdtemp(join(tmpdir(), 'memory110-'));
  const db = create({stateDir, log:()=>{}});
  t.after(async()=>{ await db.close(); await rm(stateDir, {recursive:true, force:true}); });
  return db;
}

test('#366 busy nightly task keeps prior failures, dedupe key and final page without spending another retry', async t => {
  const db = await isolated(t);
  const payload = {...target, auto:true, maxBatches:1};
  db.enqueueTask({taskType:'member_consolidate', dedupeKey:'nightly110', payload});
  const first = db.claimNextTask();
  const failure = db.failTask(first.id, 'transient failure');
  const task = db.claimNextTask({nowMs:failure.nextRunAt});
  assert.equal(task.attempts, 2);
  const start = Date.now();
  const res = await runQueuedMember({
    runtimeDb:db, getCfg:()=>({semanticAux:{...dedicated, autoMemberConsolidateEnabled:true}}),
    getSemanticAux:()=>({}), sqliteMemory:{consolidateMemberAsync:async()=>({ok:false,reason:'member_busy'})},
  }, task);
  assert.equal(res, null);
  assert.equal(db.claimNextTask({nowMs:start+29999}), null);
  const resumed = db.claimNextTask({nowMs:Date.now()+30001});
  assert.deepEqual(resumed, task);
  assert.equal(db.failTask(resumed.id, 'second failure').requeued, true);
  assert.equal(db.failTask(db.claimNextTask({nowMs:Date.now()+60000}).id, 'third failure').dead, true);
});

test('#366 doctor does not recover a running profile between heartbeats; normal queue thresholds stay valid',async t=>{
  const db = await isolated(t);
  db.enqueueTask({taskType:'member_consolidate',payload:target});
  const nowMs = Date.now();
  const profile = db.claimNextTask({nowMs});
  db.enqueueTask({taskType:'wiki_rebuild'});
  const other = db.claimNextTask();
  assert.equal(db.recoverStaleRunningTasks({staleAfterMs:1000,nowMs:Date.now()+2000}),1);
  assert.equal(db.heartbeatTask(other),false);
  assert.equal(db.heartbeatTask(profile,nowMs+30000),true);
  assert.equal(db.recoverStaleRunningTasks({staleAfterMs:1000,nowMs:nowMs+149999}),0);
  assert.equal(db.recoverStaleRunningTasks({staleAfterMs:1000,nowMs:nowMs+150001}),1);
  assert.equal(db.heartbeatTask(profile),false);
});

test('#366 busy member DLQ item remains byte-for-byte pending until successful replay',async t=>{
  const mem = await isolated(t,createSqliteMemoryEngine);
  for(let i=0;i<20;i++) mem.recordEvent({...target,scope:'qq:group:90001',nickname:'A',text:'合成摄影记录 '+i,ts:Date.now()+i});
  const entry = mem.enqueueDlq({...target,taskType:'member_consolidate_llm',errorMessage:'offline'});
  assert.equal(entry.ok,true);
  const before = mem.listDlq();
  let conflict;
  const llmMemberConsolidate = async()=>({summary:'摄影爱好者',tags:['摄影']});
  await mem.consolidateMemberAsync({...target,llmConsolidate:async()=>{
    conflict = await mem.replayAllPendingDlq({llmMemberConsolidate});
    return llmMemberConsolidate();
  }});
  assert.equal(conflict.replayed,0);
  assert.equal(conflict.results[0].reason,'member_busy');
  assert.deepEqual(mem.listDlq(),before);
  assert.equal((await mem.replayAllPendingDlq({llmMemberConsolidate})).replayed,1);
  assert.equal(mem.listDlq().length,0);
});

test('#366 explicit flush accepts a dedicated model even when the primary OpenAI channel has no URL',async()=>{
  let reply;
  const request = createMemoryV2Routes({
    getCfg:()=>({semanticAux:dedicated}),
    semanticAux:{consolidateMemberProfileWithLlm:async()=>({summary:'test'})},
    sqliteMemory:{
      flushBacklogAsync:async()=>({ok:true}),
      listStaleProfilesForConsolidation:()=>[{...target,lastSeenAt:1000,msgCount:20}],
      consolidateMemberAsync:async({llmConsolidate})=>({ok:true,mode:(await llmConsolidate(target)).summary==='test'?'llm':'rule'}),
    },
  });
  await request({method:'POST',headers:{}},{},new URL('http://localhost/api/memory-v2/flush'),
    {readBody:async()=>({}),sendJson:row=>{reply=row}});
  assert.equal(reply.deepChecked,true);
  assert.equal(reply.deepConsolidated,1);
});

test('#366 disabled model never consumes dead letters in doctor or slow queue; dedicated model enables both',async()=>{
  let calls=0, cfg={semanticAux:{enabled:false}};
  const ctx={
    getCfg:()=>cfg,
    semanticAux:{consolidateMemberProfileWithLlm:async()=>({})},
    sqliteMemory:{getDlqStats:()=>({pending:1}),replayAllPendingDlq:async()=>{calls++;return {replayed:1,failed:0}}},
  };
  async function run(){
    let status;
    await handleConsoleDoctorRoutes({method:'POST',headers:{}},{pathname:'/api/doctor/fix'},
      {...ctx,cfg,readBody:async()=>({action:'replay_dlq'}),sendJson:(_,s=200)=>{status=s}});
    const tasks=[{taskType:'dlq_replay',id:1}];
    const queue=startSlowQueue({...ctx,getSemanticAux:()=>ctx.semanticAux,getFetchMediaData:()=>null,
      runtimeDb:{recoverStaleRunningTasks:()=>0,claimNextTask:()=>tasks.shift(),completeTask:()=>{},failTask:(_,e)=>assert.fail(e)}},{});
    try{await queue.drainSlowRuntimeQueue();}finally{clearInterval(queue.slowQueueTimer);}
    return status;
  }
  assert.equal(await run(),400);
  assert.equal(calls,0);
  cfg={semanticAux:dedicated};
  assert.equal(await run(),200);
  assert.equal(calls,2);
});
