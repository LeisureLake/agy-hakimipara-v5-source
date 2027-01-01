import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAutoHealWatchdog } from '../.runtime-ts/src/auto-heal-watchdog.js';
import { handleConsoleDoctorRoutes } from '../.runtime-ts/src/bridge/console-shell.js';
import { startSlowQueue } from '../.runtime-ts/src/bridge/v5-companion-jobs.js';
import { processVisionBackfillTask } from '../.runtime-ts/src/async-vision-backfill.js';

function probe(mode) {
  const calls = { reads:0, refreshes:0 };
  const hooks = {
    discoverLsFn:async () => ({}),
    callLsRpcFn:async (_,method) => {
      if (method.endsWith('RefreshMcpServers')) {
        calls.refreshes++;
        if (mode === 'rejected') throw Error('offline');
        if (mode === 'partial' && calls.refreshes === 1) return {ok:false};
        return {};
      }
      calls.reads++;
      if (mode === 'timeout') throw Error('timeout');
      return {states:[{status:calls.refreshes ? 'MCP_SERVER_STATUS_READY':'MCP_SERVER_STATUS_ERROR',
        spec:{serverName:'agy-hakimipara_onebot'},tools:mode === 'empty' ? [] : [{name:'send'}]}]};
    },
  };
  return { hooks, calls };
}
for (const mode of ['timeout','rejected','empty','ready']) {
  test('#393 watchdog verifies service and tool status after refresh / '+mode, async t => {
    const {hooks,calls} = probe(mode);
    const watch=createAutoHealWatchdog(hooks);
    t.after(()=>watch.stop());
    const reply=await watch.runCheckOnce({nowMs:1000});
    assert.equal(reply.ok,mode==='ready');
    assert.equal(reply.stats.healedCounts.mcpRefreshes,Number(mode==='ready'));
    if(mode!=='ready')assert.doesNotMatch(reply.stats.lastSummary,/已确认|正常/);
    await watch.runCheckOnce({nowMs:61000});
    assert.equal(calls.refreshes, mode==='timeout'?0:3);
    assert.equal(calls.reads, mode==='empty'||mode==='ready'?3:2);
  });
}
test('#393 doctor reports partial failure and never exposes internal error details',async()=>{
  const {hooks,calls}=probe('partial');
  let result;
  await handleConsoleDoctorRoutes({method:'POST',headers:{}},{pathname:'/api/doctor/fix'},{
    ...hooks, cfg:{socialV2:{fastPath:{clientLsSlimMcp:false}}},readBody:async()=>({action:'refresh_mcp'}),
    sendJson:(data,code)=>result={data,code},
  });
  assert.equal(result.code,502);
  assert.match(result.data.error,/刷新失败 1\/3/);
  assert.equal(calls.reads,1);
});
test('#393 malformed tasks stop, temporary empty downloads retry',async()=>{
  assert.equal((await processVisionBackfillTask({})).retryable,false);
  const payload={key:'qq:group:12345',items:[{}]};
  const retry=await processVisionBackfillTask({payload,fetchMediaFn:async()=>[]});
  assert.equal(retry.retryable,true);
});
test('#393 superseded image jobs cannot patch state, charge old attempts or update memory',async t=>{
  const key='qq:group:12345', events=[], saves=[], attempts=[];
  const unread=['late','ready','other','dead','defer','stale'].map(messageId=>({messageId,seq:2,visionStatus:'queued'}));
  const state={unread,recentMessages:structuredClone(unread)};
  const jobs=['late','ready','dead','defer','stale'].map((messageId,id)=>({
    taskType:'vision_backfill',id,attempts:2,payload:{key,messageId,seq:2,items:id<2?[{}]:[]},
  }));
  const runtimeDb={
    recoverStaleRunningTasks:()=>0,claimNextTask:()=>jobs.shift(),
    completeTask:(id,out,now,attempt)=>{assert.equal(attempt,2);return id!==0},
    failTask:(id,err,opts)=>{attempts.push(opts);return {dead:id===2}},
  };
  const queue=startSlowQueue({
    runtimeDb,getCfg:()=>({}),getSemanticAux:()=>null,canonicalV2Key:k=>k,log:()=>{},
    getFetchMediaData:()=>async()=>[{data:'AA==',mimeType:'image/png'}],
    sqliteMemory:{recordEvent:e=>events.push(e)},saveSocialV2State:opts=>saves.push(opts),
    getSocialV2:()=>({conversations:new Map([[key,state]])}),
  },{});
  t.after(()=>clearInterval(queue.slowQueueTimer));
  assert.equal(await queue.drainSlowRuntimeQueue(),1);
  assert.equal(jobs.length,1);
  assert.deepEqual(attempts,[{attempt:2,retryable:false},{attempt:2,retryable:false}]);
  assert.deepEqual(saves,[{key},{key}]);
  assert.equal(events.length,1);
  assert.deepEqual(state.unread,state.recentMessages);
  assert.deepEqual(unread.map(m=>m.visionStatus),['queued','ready','queued','failed','queued','queued']);
});
test('#393 vision writes await the recovery writer with a distinct receipt and no synchronous fallback', async t => {
  const key = 'qq:group:12345', calls = [];
  const job = {id:21,taskType:'vision_backfill',attempts:1,payload:{key,messageId:'123',items:[{}]}};
  const jobs = [job];
  const queue = startSlowQueue({
    runtimeDb:{recoverStaleRunningTasks:()=>0,claimNextTask:()=>jobs.shift(),completeTask:()=>true,
      failTask:()=>calls.push('retry')},
    getCfg:()=>({}),getSemanticAux:()=>null,canonicalV2Key:k=>k,log:()=>{},
    getFetchMediaData:()=>async()=>[{data:'AA==',mimeType:'image/png'}],
    getSocialV2:()=>({conversations:new Map()}),
    sqliteMemory:{
      recordEvent:()=>calls.push('sync'),
      async recordEventAsync(event){
        await new Promise(resolve=>setImmediate(resolve));
        calls.push([event.scope,event.messageId]);
        throw Error('temporary storage unavailable');
      }
    }
  },{});
  t.after(()=>clearInterval(queue.slowQueueTimer));
  assert.equal(await queue.drainSlowRuntimeQueue(),1);
  assert.deepEqual(calls,[[key,'vision:123']]);
});
