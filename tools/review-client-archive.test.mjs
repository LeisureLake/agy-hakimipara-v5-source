import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import * as runner from '../.runtime-ts/src/client-ls-runner.js';

test('explicit desktop host without a reliable version defers archive', () => {
  const host = {source:'explicit-host'};
  const defer = runner.shouldDeferArchiveUntilIdle;
  assert.equal(defer(host), true);
  assert.equal(defer({...host, lsVersion:'unknown'}), true);
  assert.equal(defer({...host, version:'2.40.9'}), false);
  assert.equal(defer({...host, ideVersion:'2.41.0'}), true);
  assert.equal(defer({}), false);
});

for (const fresh of [false, true]) {
  test('unversioned desktop archives only after IDLE on ' + (fresh ? 'new turn' : 'follow-up'), async t => {
    const homeDir = mkdtempSync(join(tmpdir(),'agy-archive-'));
    t.after(() => {
      runner.setClientLsHost(null);
      rmSync(homeDir,{recursive:true,force:true});
    });
    const id = randomUUID();
    const events = [];
    let sent = false, polls = 0;
    const fetchImpl = async (url, init) => {
      const rpc = String(url).split('/').at(-1);
      const body = JSON.parse(init.body || '{}');
      if (rpc === 'GetWorkspaceInfos') return Response.json({workspaceInfos:[]});
      if (rpc === 'GetCascadeModelConfigData') return Response.json({
        clientModelConfigs:[{modelId:'flash',label:'Flash',modelOrAlias:{model:'flash'}}]
      });
      if (rpc === 'CreateConversation' || rpc === 'SendUserCascadeMessage') {
        events.push('sent');
        sent = true;
        return Response.json({conversationId:id});
      }
      if (rpc === 'GetConversation') {
        const running = sent && ++polls === 1;
        if (sent) events.push(running?'running':'idle');
        return Response.json({state:{runState:running?'RUN_STATE_RUNNING':'RUN_STATE_IDLE'}});
      }
      if (rpc === 'GetCascadeTrajectory') {
        const steps = sent ? [{type:'CORTEX_STEP_TYPE_USER_INPUT'},
          {type:'CORTEX_STEP_TYPE_PLANNER_RESPONSE',status:'CORTEX_STEP_STATUS_DONE',plannerResponse:{response:'verified'}}] : [];
        return Response.json({trajectory:{cascadeId:id,steps}});
      }
      if (rpc.startsWith('UpdateConversation') && body.annotations?.archived) {
        events.push('archive');
        return Response.json({conversationId:id});
      }
      return Response.json({});
    };
    runner.setClientLsHost({address:'127.0.0.1:3101',fetchImpl});
    const endpoint = await runner.discoverClientLanguageServer({force:true});
    assert.equal(endpoint?.source,'explicit-host');
    assert.equal(endpoint.lsVersion,undefined);
    const turn = await runner.executeClientLsTurn({
      homeDir,workspaceDir:homeDir,stateDir:join(homeDir,'state'),conversationId:fresh?'':id,
      fetchImpl,promptText:'test',model:'flash',rawEnvelope:true,registerSandbox:false,
      pollIntervalMs:10,timeoutMs:3000,archiveConversation:true,
    });
    assert.equal(turn.response,'verified');
    assert.deepEqual(events.filter((e,i)=>events[i-1]!==e),['sent','running','idle','archive']);
  });
}
