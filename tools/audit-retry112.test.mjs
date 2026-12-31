import test from 'node:test';
import assert from 'node:assert/strict';
import { PendingWakes } from '../.runtime-ts/src/v5/wake-ownership.js';
import { createWakeDelivery } from '../.runtime-ts/src/v5/wake-delivery.js';

import { createWakeSchedulerRuntime } from '../.runtime-ts/src/bridge/wake-scheduler-runtime.js';

function fixture(t, waits=1) {
  t.mock.timers.enable({apis:['setTimeout']});
  const noop=()=>{}, key='qq:group:42', delivered=[], queued=[];
  const state=()=>({wakeConfig:{},wakeTimes:[],unread:[
    {seq:1,userId:'A',receivedAt:1},{seq:2,userId:'B',receivedAt:2},
  ]});
  let st=state(), busy=false;
  const send=createWakeDelivery({
    cfg:{},pendingWakeKeys:new PendingWakes(),getCurrentMode:()=> 'reserved2',socialV2:{},
    getSocialV2State:()=>st,isGroupMutedNow:()=>false,isSessionAllowedInCurrentMode:()=>true,
    isDirectedWakeReason:()=>true,log:noop,saveSocialV2State:noop,armPendingWakeLease:noop,
    disarmPendingWakeLease:noop,rollbackFactCheckAutoCooldown:noop,clearPendingFactCheckCooldown:noop,
    wakeReasonSeq:r=>Number(/@seq(\d+)$/.exec(r)?.[1]||0),
    deliverPrompt:async(k,text,opts)=>{delivered.push(opts)},
  },()=>({isConversationBusyV2:()=>busy,cancelReplyCheckV2:noop,setupSleepTimerV2:noop,
    queueBusyWakeV2:(k,s,r,at,seq)=>queued.push(seq)}),()=>false,()=>({waitMs:waits-->0?5:0,isDirectWake:true}),noop);
  return {st,delivered,queued,reset(){st=state()},busy(){busy=true},
    start:(seq=1,reason='atMention',at=3)=>send(key,reason,at,null,null,seq),
    async tick(){t.mock.timers.tick(5);await new Promise(r=>setImmediate(r))}};
}
test('#367 repeated rate limits retain the first explicit target across interjections',async t=>{
  const f=fixture(t,2);
  await f.start();
  f.st.unread.push({seq:3,userId:'C',receivedAt:3});
  await f.tick();
  assert.equal(f.delivered.length,0);
  await f.tick();
  assert.deepEqual(f.delivered.map(o=>[o.triggerSeq,o.retry.count]),[[1,2]]);
});
for(const [reason,at,seq] of [['atMention@seq1',3,1],['atMention',1,1],['atMention',3,2]]){
  test('#367 retry respects reason seq before timestamp fallback '+reason+' '+at,async t=>{
    const f=fixture(t);await f.start(0,reason,at);await f.tick();
    assert.deepEqual(f.delivered.map(o=>o.triggerSeq),[seq]);
  });
}
for(const action of ['recall','removed','reset']){
  test('#367 no retry to an interjector after '+action,async t=>{
    const f=fixture(t);await f.start();
    if(action==='removed')f.st.unread.shift();
    if(action==='recall')f.st.unread[0].recalled=true;
    if(action==='reset')f.reset();
    await f.tick();
    assert.deepEqual(f.delivered,[]);
    await f.start(2);
    assert.deepEqual(f.delivered.map(o=>o.triggerSeq),[2]);
  });
}
test('#367 retry passing through the busy queue keeps A as its target',async t=>{
  const f=fixture(t);await f.start();f.busy();await f.tick();
  assert.deepEqual(f.queued,[1]);assert.deepEqual(f.delivered,[]);
});
test('#367 a busy queue cannot replay a withdrawn trigger against a newer unread row',()=>{
  const key='qq:group:42';
  const st={lastUnreadSeq:2,unread:[{seq:1,receivedAt:1},{seq:2,receivedAt:2}]};
  const scheduler=createWakeSchedulerRuntime({
    cfg:{},getSocialV2State:()=>st,log:()=>{},pendingWakeKeys:new Set([key]),
    socialV2:{conversations:new Map([[key,st]])},getState:()=>({}),
  });
  scheduler.queueBusyWakeV2(key,st,'atMention',3,1);
  assert.equal(st.pendingWakeReasons[0].seq,1);
  st.unread.shift();
  assert.equal(scheduler.replayPendingWakeReasonsV2(key),null);
  assert.deepEqual(st.pendingWakeReasons,[]);
});
for(const change of ['recalled-with-C','same-seq-new-sender','same-seq-new-message']){
  test('#367 refuse a changed original while C interjects: '+change,async t=>{
    const f=fixture(t);
    f.st.unread[0].messageId='msg-A';
    await f.start();
    f.st.unread.push({seq:3,userId:'C',receivedAt:3});
    if(change==='recalled-with-C')f.st.unread[0].recalled=true;
    if(change==='same-seq-new-sender')f.st.unread[0].userId='C';
    if(change==='same-seq-new-message')f.st.unread[0].messageId='msg-C';
    await f.tick();
    assert.deepEqual(f.delivered,[]);
  });
}
