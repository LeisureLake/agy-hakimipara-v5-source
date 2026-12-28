// All requests terminate in this synthetic host. Never use real accounts or activity logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import * as runner from '../.runtime-ts/src/client-ls-runner.js';

let port = 3200;
function fixture(t, dispatch) {
  const homeDir = mkdtempSync(join(tmpdir(), 'client-fault-'));
  const id = randomUUID();
  const calls = [];
  t.after(() => {
    runner.setClientLsHost(null);
    rmSync(homeDir, {recursive:true, force:true});
  });
  const fetchImpl = async (url, init) => {
    const method = String(url).split('/').at(-1);
    calls.push(method);
    if (method === 'GetWorkspaceInfos') return Response.json({workspaceInfos:[]});
    if (method === 'GetCascadeModelConfigData') return Response.json({
      clientModelConfigs:[{modelId:'flash',label:'Flash',modelOrAlias:{model:'flash'}}]
    });
    return await dispatch(method, id, JSON.parse(init.body)) ?? Response.json({});
  };
  runner.setClientLsHost({address:'127.0.0.1:' + port++,fetchImpl});
  const turn = (extra={}) => runner.executeClientLsTurn({
    homeDir, workspaceDir:homeDir, stateDir:join(homeDir,'state'), conversationId:id,
    fetchImpl, promptText:'offline',model:'flash',rawEnvelope:true,registerSandbox:false,
    pollIntervalMs:10,timeoutMs:2500, archiveConversation:true, ...extra,
  });
  return {turn,calls,id,fetchImpl};
}

for (const mode of ['follow-up','fresh','fallback','standby','retry']) {
  for (const fault of ['connection closed','unknown transport error','timeout','502']) {
    test(mode + ' / lost response: ' + fault, async t => {
      let accepted = 0;
      const {turn,calls,id} = fixture(t, (method, cid) => {
        if (method === 'CreateConversation' && mode === 'fallback')
          return Response.json({message:'unimplemented'}, {status:501});
        if (method === 'StartCascade') return Response.json({cascadeId:cid});
        if (method === 'SendUserCascadeMessage' || method === 'CreateConversation') {
          accepted++;
          if (fault === '502') return Response.json({message:'bad gateway'}, {status:502});
          if (fault === 'timeout') throw new DOMException('timeout', 'TimeoutError');
          throw Error(fault);
        }
        if (method === 'GetConversation') return Response.json({state:{runState:'RUN_STATE_RUNNING'}});
      });
      await assert.rejects(turn({
        conversationId:['fresh','fallback'].includes(mode)?'':id,
        standbyBootstrap:mode==='standby', _isFirstOutputRetry:mode==='retry',
      }));
      assert.equal(accepted, 1, 'do not replay ambiguous submissions');
      assert.deepEqual(calls.filter(m=>/^(UpdateConversation|CancelCascade|DeleteCascade)/.test(m)), []);
    });
  }
}

for (const state of ['RUN_STATE_RUNNING','RUN_STATE_WAITING','missing','disconnected','RUN_STATE_IDLE']) {
  test('rotation archive checks state: '+state, async t => {
    const {calls,id,fetchImpl} = fixture(t, method=>{
      if (method==='GetConversation') {
        if (state==='disconnected') throw Error('offline');
        return Response.json(state==='missing'?{}:{conversation:{state:{runState:state}}});
      }
      if (method==='UpdateConversation') return Response.json({ok:true});
    });
    const ok = await runner.archiveClientConversationQuietly(id,{fetchImpl});
    const idle = state==='RUN_STATE_IDLE';
    assert.equal(ok,idle);
    assert.deepEqual(calls.filter(m=>/^(UpdateConversation|DeleteCascade)/.test(m)),idle?['UpdateConversation']:[]);
  });
}
test('archive fallback pauses when a new turn starts between RPCs', async t=>{
  let state='RUN_STATE_IDLE';
  const {calls,id,fetchImpl}=fixture(t,method=>{
    if (method==='GetConversation') return Response.json({state:{runState:state}});
    if (method==='UpdateConversation') {
      state='RUN_STATE_RUNNING';
      return Response.json({});
    }
  });
  assert.equal(await runner.archiveClientConversationQuietly(id,{fetchImpl}), false);
  assert.deepEqual(calls.filter(m=>/^(UpdateConversation|DeleteCascade)/.test(m)),['UpdateConversation']);
});

test('failed idle archive cannot delete a desktop conversation',async t=>{
  const {calls,id,fetchImpl}=fixture(t,method=>{
    if (method==='GetConversation') return Response.json({state:{runState:'RUN_STATE_IDLE'}});
    if (method.startsWith('UpdateConversation')) throw Error('offline');
  });
  assert.equal(await runner.archiveClientConversationQuietly(id,{fetchImpl}),false);
  assert.ok(!calls.includes('DeleteCascadeTrajectory'));
});

test('successful create with missing id cannot trigger replay',async t=>{
  const {turn,calls}=fixture(t,()=>Response.json({}));
  await assert.rejects(turn({conversationId:''}), /缺少会话 ID/);
  assert.deepEqual(calls.filter(m=>['StartCascade','SendUserCascadeMessage','CreateConversation'].includes(m)),['CreateConversation']);
});

for (const runState of ['RUN_STATE_RUNNING','RUN_STATE_WAITING','RUN_STATE_IDLE','missing','offline']) {
  test('retry safety after unconfirmed cancellation / '+runState,async ()=>{
    const {isCascadeStillRunningOnEndpoint}=await import('../.runtime-ts/src/client-ls/first-output-stall.js');
    const unsafe=await isCascadeStillRunningOnEndpoint({address:'offline'},'fixture',{
      requireIdle:true,callClientLsRpc:async()=>{
        if (runState==='offline') throw Error('offline');
        return runState==='missing'?{}:{state:{runState}};
      }
    });
    assert.equal(unsafe,runState!=='RUN_STATE_IDLE');
  });
}
