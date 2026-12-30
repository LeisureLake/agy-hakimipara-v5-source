import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryRoleName, memberRoleScope } from '../.runtime-ts/src/memory/text-and-member-heuristics.js';
import { createMemoryV2Routes } from '../.runtime-ts/src/routes/memory-v2.js';
import { handleConsoleDoctorRoutes } from '../.runtime-ts/src/bridge/console-shell.js';
import { startSlowQueue } from '../.runtime-ts/src/bridge/v5-companion-jobs.js';
import { createAffectionTask } from '../.runtime-ts/src/v5/semantic-memory.js';
import { routeDomains } from '../.runtime-ts/src/bridge/v5-console-context.js';

const gid = '73001', uid = '73002';
const roleMap = () => new Map([['qq:group:'+gid,'工程师'],['wechat:group:'+gid,'园艺师'],
  ['qq:private:'+uid,'教师'],['wechat:private:'+uid,'翻译']]);

function fixture() {
  const roles=roleMap();
  const seen=[];
  const input={groupId:gid,userId:uid,currentProfile:{scope:'wechat:group:'+gid}};
  const ctx={
    resolveSessionRole:scope=>roles.get(scope) ?? null, selfDisplayName:'旧显示名',
    getCfg:()=>({semanticAux:{enabled:true}}),
    semanticAux:{
      consolidateMemberProfileWithLlm:async m=>{seen.push([m.currentProfile.scope,m.roleName]);return {}},
      consolidateEventsWithLlm:async m=>{seen.push([m.scope,m.roleName]);return {}},
    },
    sqliteMemory:{
      consolidateMemberAsync:async({llmConsolidate})=>{await llmConsolidate(input);return {ok:true,mode:'llm'}},
      flushBacklogAsync:async()=>({ok:true}),
      listStaleProfilesForConsolidation:()=>[{groupId:gid,userId:uid,lastSeenAt:1000,msgCount:20}],
      replayAllPendingDlq:async({llmConsolidate,llmMemberConsolidate})=>{
        await llmMemberConsolidate(input);
        await llmConsolidate({scope:'qq:group:'+gid,events:[]});
        return {ok:true,replayed:2,failed:0};
      },
    },
  };
  return {ctx,input,roles,seen};
}

test('#334 profile scope wins over a conflicting group, private and external keys stay isolated',()=>{
  for(const [scope,name] of roleMap()){
    const key=memberRoleScope({groupId:gid,userId:uid,currentProfile:{scope}});
    assert.equal(key,scope);assert.equal(memoryRoleName({resolveSessionRole:k=>roleMap().get(k)},key),name);
  }
  assert.equal(memberRoleScope({},gid,uid),'qq:group:'+gid);
  assert.equal(memberRoleScope({},'private',uid),'qq:private:'+uid);
  assert.equal(memberRoleScope({},'wechat:'+gid,uid),'wechat:group:'+gid);
  assert.equal(memberRoleScope({},'wechat:private',uid),'wechat:private:'+uid);
  assert.equal(memberRoleScope({groupId:'ext:discord:group:42'}),'ext:discord:group:42');
  assert.equal(memoryRoleName({selfDisplayName:' 旧显示名 '}),'旧显示名');
  assert.equal(memoryRoleName({selfDisplayName:'旧',getSelfDisplayName:()=> ' 新 '}),'新');
  assert.equal(memoryRoleName({resolveSessionRole:()=>null,getSelfDisplayName:()=> ' '}),'当前角色');
});

test('#334 manual, backlog and DLQ consolidation resolve the role again after a switch',async()=>{
  const {ctx,roles,seen,input}=fixture();
  const request=createMemoryV2Routes(ctx);
  const post=async path=>{
    let response;
    assert.equal(await request({method:'POST',headers:{}},{},new URL('http://localhost/api/memory-v2/'+path),
      {readBody:async()=>({groupId:gid,userId:uid,all:true}),sendJson:r=>{response=r}}),true);
    assert.equal(response.ok,true);
  };
  await post('member-consolidate');
  roles.set(input.currentProfile.scope,'飞行员');
  await post('flush');
  await post('dlq-replay');
  assert.deepEqual(seen.map(r=>r[1]),['园艺师','飞行员','飞行员','工程师']);
});

test('#334 doctor and background replay use the same role as explicit consolidation',async()=>{
  const {ctx,seen}=fixture();
  let response;
  await handleConsoleDoctorRoutes({method:'POST',headers:{}},{pathname:'/api/doctor/fix'},
    {...ctx,cfg:ctx.getCfg(),readBody:async()=>({action:'replay_dlq'}),sendJson:r=>{response=r}});
  assert.equal(response.ok,true);
  const tasks=['member_consolidate','dlq_replay'].map((taskType,id)=>({taskType,id,payload:{groupId:gid,userId:uid}}));
  const queue=startSlowQueue({...ctx,getSemanticAux:()=>ctx.semanticAux,getFetchMediaData:()=>null,
    runtimeDb:{recoverStaleRunningTasks:()=>0,claimNextTask:()=>tasks.shift(),completeTask:()=>{},failTask:(_,e)=>assert.fail(e)}},{});
  try {assert.equal(await queue.drainSlowRuntimeQueue(),2)} finally {clearInterval(queue.slowQueueTimer)}
  assert.deepEqual(seen.map(r=>r[1]),['园艺师','工程师','园艺师','园艺师','工程师']);
});

test('#334 console bindings stay live and missing persona uses neutral semantic prompts',async()=>{
  const {ctx}=fixture();
  let display='演示账号';
  const bindings=routeDomains[0]({...ctx,deps:{},getSelfDisplayName:()=>display,readRoleState:()=>({})});
  assert.equal(bindings.getSelfDisplayName(),display);
  assert.equal(bindings.getRoleName('qq:group:'+gid),'工程师');
  display='替换昵称';
  assert.equal(bindings.getRoleName('qq:group:8000'),display);
  let prompt;
  const evaluate=createAffectionTask(async p=>{prompt=p;return {}});
  await evaluate({roleName:' ',dialogueEvents:[{text:'晚安',isSelf:true}]});
  assert.match(prompt.systemPrompt,/当前角色/);
  assert.doesNotMatch(prompt.systemPrompt+prompt.userPrompt,/猫猫|哈基米/);
});
