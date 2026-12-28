// Offline end-to-end runner exercise. This is not a desktop integration result.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as runner from '../.runtime-ts/src/client-ls-runner.js';

test('20 isolated contexts × 5 turns: real runner, synthetic model and trajectory',async t=>{
  const homeDir=mkdtempSync(join(tmpdir(),'v5-chain-'));
  t.after(()=>{
    runner.setClientLsHost(null);
    rmSync(homeDir,{recursive:true,force:true});
  });
  const sessions=new Map();
  let sends=0,archives=0,wrong=0;
  const fetchImpl=async (url,opts)=>{
    const method=String(url).split('/').pop();
    const body=JSON.parse(opts.body);
    const id=body.cascadeId??body.conversationId;
    const s=sessions.get(id);
    if(method==='GetWorkspaceInfos')return Response.json({workspaceInfos:[]});
    if(method==='GetCascadeModelConfigData')return Response.json({clientModelConfigs:[
      {label:'Flash',modelId:'flash',modelOrAlias:{model:'flash'}}]});
    if(method==='CreateConversation'||method==='SendUserCascadeMessage'){
      const key=id??randomUUID();
      const ctx=s??{steps:[]};
      ctx.polls=0;
      const text=(body.prompt??body.items)[0].text;
      ctx.steps.push({type:'CORTEX_STEP_TYPE_USER_INPUT',userInput:{text}},
        {type:'CORTEX_STEP_TYPE_PLANNER_RESPONSE',status:'CORTEX_STEP_STATUS_DONE',plannerResponse:{response:'ACK-'+text}});
      sessions.set(key,ctx);
      sends++;
      return Response.json({conversationId:key});
    }
    if(method==='GetConversation')return Response.json({state:{runState:++s.polls===1?'RUN_STATE_RUNNING':'RUN_STATE_IDLE'}});
    if(method==='GetCascadeTrajectory')return Response.json({trajectory:{cascadeId:id,steps:s.steps}});
    if(method.startsWith('UpdateConversation')&&body.annotations?.archived){
      if(!s||s.polls<2)wrong++;
      archives++;
      return Response.json({conversationId:id});
    }
    return Response.json({});
  };
  runner.setClientLsHost({address:'127.0.0.1:3891',fetchImpl});
  await Promise.all(Array.from({length:20},async (_,i)=>{
    let id='';
    for(let j=0;j<5;j++){
      const value='sample-'+i+'-'+j;
      const turn=await runner.executeClientLsTurn({
        homeDir,workspaceDir:homeDir,stateDir:join(homeDir,'state'),model:'flash',
        fetchImpl,conversationId:id,promptText:value,sessionKey:'private:'+(10000+i),
        rawEnvelope:true,registerSandbox:false,archiveConversation:true,pollIntervalMs:10,timeoutMs:5000,
      });
      assert.equal(turn.response,'ACK-'+value);
      if(j)assert.equal(turn.conversationId,id);
      id=turn.conversationId;
    }
  }));
  assert.deepEqual([sessions.size,sends,archives,wrong],[20,100,100,0]);
});
