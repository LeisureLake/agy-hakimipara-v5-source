import assert from 'node:assert/strict';
import test from 'node:test';
import {createSessionsAndLiveRoutes} from '../.runtime-ts/src/routes/sessions-and-live.js';
import {runControl,consolePolicy} from '../.runtime-ts/src/v5/console-turn.js';
import {evaluateScopedMcpAccess} from '../.runtime-ts/src/v5/turn-access-policy.js';
import {makePlan,rejectUnsafe,completeTurn} from '../.runtime-ts/src/bridge/v5-envelope-plan.js';

const key='qq:group:8';
const inject='/api/live/inject',notify='/api/console/notify-ai';
function setup(){
  const leases=new Map(), requests=[];
  const ctx={currentMode:'reserved2',dshReady:true,allowed:()=>true,modeAllowed:()=>true,
    cfg:{socialV2:{fastPath:{enabled:true,scopedReadOnlyMcp:'auto'}}},state:{sessions:{[key]:'s'}},
    log:()=>{},appendActivity:()=>{},resolveSessionRole:()=>'',selfIdentityTextV2:()=>'',ensureSession:async()=> 's',
    getSocialV2State:()=>({agentToken:'synthetic'}),buildV2TargetTokenHeader:()=>'',activeTurnReadOnlyLeases:leases,
    deliverPrompt:async(k,prompt,opts)=>{requests.push({k,prompt,opts});return {ok:true};}};
  const route=createSessionsAndLiveRoutes(ctx);
  async function post(endpoint,text){
    let reply;
    await route({method:'POST'},{},new URL(endpoint,'http://localhost'),{
      readBody:async()=>({key,text,message:text}),sendJson:r=>{reply=r;}});
    return reply;
  }
  const allowed=(toolName,requestedKey=key)=>evaluateScopedMcpAccess({boundKey:key,requestedKey,toolName,
    turnPolicy:consolePolicy(leases,key,leases.get(key)??null),scopedReadOnlyMcp:'auto'}).allowed;
  return {ctx,leases,requests,post,allowed};
}

test('#362 explicit admin action is scoped to this injection, never a blanket grant',async()=>{
  for(const [endpoint,text,grant] of [[inject,'撤回最后一条',true],[notify,'撤回最后一条',false],[inject,'你好',false]]){
    const f=setup();
    const lease={expiresAt:Date.now()+60000,enforceTextReadOnly:true,enforceActionGate:true,allowedCategories:[]};
    f.leases.set(key,lease);
    assert.ok((await f.post(endpoint,text)).ok);
    const [{prompt,opts}]=f.requests;
    assert.match(prompt,/seq="0"/);
    const c=new AbortController();
    await runControl('s',{...opts,recallSignal:c.signal},async()=>{
      assert.equal(f.allowed('qq_recall_message'),grant);
      for(const name of ['qq_send_message','qq_reply','qq_send_voice','qq_share_music'])assert.equal(f.allowed(name),false);
      assert.equal(f.allowed('qq_recall_message','qq:group:7'),false);
      c.abort();
      assert.equal(f.allowed('qq_recall_message'),false);
    });
    assert.equal(f.leases.get(key),lease);
    assert.equal(f.allowed('qq_recall_message'),false);
  }
});
test('#362 no lease required for explicit recall; later lease survives rejection',async()=>{
  const f=setup();
  await f.post(inject,'把刚才那几条消息撤回');
  const newer={expiresAt:Date.now()+60000,enforceActionGate:true,allowedCategories:[]};
  await assert.rejects(runControl('s',{...f.requests[0].opts,recallSignal:null},async()=>{
    assert.equal(f.allowed('qq_recall_message'),true);
    f.leases.set(key,newer);
    assert.equal(f.allowed('qq_recall_message'),false);
    throw Error('cancelled');
  }),/cancelled/);
  assert.equal(f.leases.get(key),newer);
});
test('#362 notification cannot rebind an old token after session initialization',async()=>{
  const f=setup();
  f.ctx.ensureSession=async()=>{f.ctx.getSocialV2State=()=>({agentToken:'changed'});return 's';};
  assert.equal((await f.post(notify,'提示')).ok,false);
  assert.equal(f.requests.length,0);
});
test('#362 safety interception and poisoned streams do not consume seq=0 or roaming unread',async()=>{
  for(const [throughSeq,activeRoamTurn,expected] of [[0,null,0],[null,{},0],[2,null,1]]){
    let ack=0;
    const input={frame:{sessionId:'s'},streamSt:{poisoned:true},fastEnv:{throughSeq},activeRoamTurn,key,
      stFast:{},cfg:{},progress:{},services:{markReadCalledKeys:new Set(),sendToolSucceededSessions:new Set(),
        acknowledgeMessagesV2:()=>ack++,readThroughSeqV2:()=>2,saveSocialV2State:()=>{},shouldAuditKey:()=>true,
        hasKnownTokenFragment:()=>true,log:()=>{},appendActivity:()=>{},interceptOwnerCooldowns:new Map(),sendToQQ:async()=>{} }};
    makePlan(input);
    assert.equal(input.progress.fastEnvelopeHandled,true);
    assert.equal(ack,expected);
    input.progress={};
    await rejectUnsafe({...input,allSanitized:['secret-token-do-not-echo']});
    assert.equal(input.progress.fastEnvelopeHandled,true);
    assert.equal(ack,expected*2);
  }
});

test('#362 an expired in-flight silent turn does not mark incoming messages or consume the next notice',async()=>{
  const silentTurns=new Map([['s',[{ts:1},{ts:Date.now()}]]]);
  const services={log:()=>{},SILENT_TURN_TIMEOUT_MS:60000,botPermissions:{resetTurnCounters:()=>{}},
    handleTurnPostWakeSettlement:()=>assert.fail('silent turn settled as normal')};
  for(const id of ['v2TurnStartAt','sendToolSucceededSessions','collectors','turnLeaseNoted','nonSendToolCounts',
    'pendingSendToolCalls','toolCallNames','markReadCalledKeys','wakeConfigUpdatedKeys'])services[id]=new Map();
  const turn={services,frame:{sessionId:'s'},currentMode:'reserved2',key,progress:{isSilentTurn:true},
    social:{silentTurns,exitingSessions:new Set()}};
  await completeTurn(turn);
  assert.equal(silentTurns.get('s').length,1);
  silentTurns.get('s')[0].ts=1;
  await completeTurn(turn);
  assert.equal(silentTurns.size,0);
});
test('#362 synchronous launch failure releases temporary scope without touching existing policy',async()=>{
  const f=setup();
  await f.post(inject,'撤回最后一条');
  await assert.rejects(async()=>runControl('s',{...f.requests[0].opts,recallSignal:null},()=>{throw Error('startup');}),/startup/);
  assert.equal(f.allowed('qq_recall_message'),false);
});
