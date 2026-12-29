import assert from 'node:assert/strict';
import {test} from 'node:test';
import {prepareProvider} from '../.runtime-ts/src/v5/qq-turn.js';
import {createOwnerContext} from '../.runtime-ts/src/bridge/v5-owner-state.js';
import {createBiliAndReminderRuntime} from '../.runtime-ts/src/bridge/bili-and-reminder-scheduler.js';

const key='private:71000';
const request={key,opts:{eventId:'19'},promptText:'fixture'};

test('expired continuations stop without starting a replacement role',async()=>{
  const missing=await prepareProvider({}, {...request,opts:{isProviderContinuation:true}}, 'old','',{});
  assert.equal(missing.ok,false);
  const latest={scopeId:'last'};
  const result=await prepareProvider({}, {...request,opts:{isProviderContinuation:true}}, 'old','',{
    getLatestContext:()=>latest,
  });
  assert.equal(result.providerActive.context,latest);
  assert.equal(result.sessionId,'old');
});

test('unavailable role context reports once and never rotates to a different role',async()=>{
  const reports=[];
  for(const silent of [false,true]){
    const base={log(){},appendActivity(){},reportTurnFailure:(...args)=>reports.push(args)};
    const result=await prepareProvider(base,{key,opts:{silent}},'session','',{
      prepareTurnForPrompt:async()=>({active:true,ok:false,error:'offline'}),
    });
    assert.deepEqual(result,{ok:false,error:'offline'});
  }
  assert.equal(reports.length,1);
  assert.equal(reports[0][0],key);
});

for (const mode of ['queued','rotated','local']) {
  test('scope switch discards other role history and preserves unrelated conversations: '+mode,async()=>{
    const other={messageId:19,text:'outside'};
    const current={messageId:19,text:'inside'};
    const social={
      silentContext:new Map([[key,'old']]),
      pendingSummaries:new Map([[key,'old']]),
      recentMessages:new Map([[key,[{messageId:18},current]],['other',[other]]]),
    };
    const state={carryoverSummary:'summary',_promptDietCursor:1};
    const calls=[];
    const base={
      log(){},social,getSocialV2State:()=>state,isAgyBackend:mode!=='local',
      elasticRollover:{clearPreWashedSummary:k=>calls.push('clear '+k)},
      api:{rotateSessionConversation:(id,reason)=>{
        calls.push(id+' '+reason);
        return {[mode]:true};
      }},
      retireSession:k=>calls.push('retire '+k),
      ensureSession:async k=>{calls.push('ensure '+k);return 'new';},
    };
    const turn={sessionId:'old'};
    const result=await prepareProvider(base,request,'old','',{
      prepareTurnForPrompt:async()=>({active:true,ok:true,scopeChanged:true,turn,context:{scopeId:'fresh'}}),
    });
    assert.equal(result.sessionId,mode==='rotated'?'old':'new');
    assert.equal(turn.sessionId,result.sessionId);
    assert.equal(result.rotatedReason,'provider_scope_switch');
    assert.deepEqual(calls,['clear '+key,...(mode==='local'?[]:['old provider_scope_switch']),
      ...(mode==='rotated'?[]:['retire '+key,'ensure '+key])]);
    assert.deepEqual(state,{carryoverSummary:''});
    assert.equal(social.silentContext.size+social.pendingSummaries.size,0);
    assert.deepEqual(social.recentMessages.get(key),[current]);
    assert.deepEqual(social.recentMessages.get('other'),[other]);
  });
}

test('owner merge retains newest sleep history, deduplicates logs and trims only merged history',()=>{
  const primary={key:'qq',ownerProactive:{
    lastChatTime:20,lastOwnerIncomingAt:5,sleepEnteredAt:7,isSleeping:true,
    logs:[{ts:1,text:'same'},{ts:2,text:'new'}],
  }};
  const sibling={key:'wechat',ownerProactive:{
    lastChatTime:9,lastOwnerIncomingAt:80,lastWokeUpAt:9,isSleeping:false,
    logs:[{ts:1,text:'same'},{ts:1,text:'different'}],
  }};
  const conversations=new Map([['qq',primary],['wechat',sibling]]);
  const ctx=createOwnerContext({
    cfg:{ownerQQ:'71000'},convKey:(_kind,_id,platform)=>platform,
    resolveOwnerWechatUid:()=>'owner',getSocialV2State:k=>conversations.get(k),
    socialV2:{conversations},checkOwnerChat:()=>false,
  });
  const merged=ctx.ensureOwnerProactiveState(sibling);
  assert.equal(merged,primary.ownerProactive);
  assert.equal(merged,sibling.ownerProactive);
  assert.equal(merged.lastChatTime,20);
  assert.equal(merged.lastOwnerIncomingAt,80);
  assert.equal(merged.isSleeping,false);
  assert.deepEqual(merged.logs.map(x=>x.text),['same','different','new']);
  const outsider={key:'other',ownerProactive:{logs:[]}};
  assert.notEqual(ctx.ensureOwnerProactiveState(outsider),merged);
  sibling.ownerProactive={sleepEnteredAt:8,isSleeping:true,logs:Array.from({length:68},(_,i)=>({ts:i+3,text:String(i)}))};
  ctx.ensureOwnerProactiveState(primary);
  assert.equal(merged.logs.length,60);
  assert.equal(merged.logs[0].text,'8');
  assert.equal(merged.isSleeping,false);
  assert.equal(ctx.ensureOwnerProactiveState(primary).logs.length,60);
});

function scheduler() {
  const biliRuntime={wakeCounter:new Map(),activeTurns:new Map()};
  const socialV2={paused:false};
  const requests=[];
  let ready=true;
  const runtime=createBiliAndReminderRuntime({
    cfg:{role:{injectEveryNWakes:3}},socialV2,biliRuntime,
    getDshReady:()=>ready,log(){},appendActivity(){},resolvePresetName:s=>s,
    pendingCarryoverReasons:new Map(),isOwnerBiliSessionKey:()=>false,
    sharedMemory:{buildPromptInjection:()=>''},currentRoleHintV2:()=>'<role>',
    ensureChatModel:async()=>{},api:{
      events:{},sessions:{create:async()=>{},prompt(message){
        const waiter=Promise.withResolvers();
        requests.push({...waiter,message});
        return waiter.promise;
      }},
    },
  });
  return {biliRuntime,socialV2,requests,offline:()=>{ready=false;},send:runtime.dispatchBiliWakePrompt};
}

test('paused scheduler skips automatic wakes and reserves only accepted work',async()=>{
  const {send,socialV2,biliRuntime,offline,requests}=scheduler();
  socialV2.paused=true;
  await send('fixture','skip');
  assert.equal(requests.length,0);
  const active=send('fixture','admin',{fromAdmin:true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,1);
  assert.match(requests[0].message.content[0].text,/<role>/);
  requests[0].resolve({result:{ok:true}});
  await active;
  assert.equal(biliRuntime.activeTurns.get('fixture').count,1);
  offline();
  await send('fixture','offline',{fromAdmin:true});
  assert.equal(requests.length,1);
});

test('overlapping rejected and failed wake submissions each release only one reservation',async()=>{
  const {send,biliRuntime,requests}=scheduler();
  const a=send('fixture','one'),b=send('fixture','two');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,2);
  assert.doesNotMatch(requests[1].message.content[0].text,/<role>/);
  assert.equal(biliRuntime.activeTurns.get('fixture').count,2);
  requests[1].resolve({result:{ok:false}});
  await b;
  assert.equal(biliRuntime.activeTurns.get('fixture').count,1);
  requests[0].reject(new Error('queue offline'));
  await a;
  assert.equal(biliRuntime.activeTurns.has('fixture'),false);
});
