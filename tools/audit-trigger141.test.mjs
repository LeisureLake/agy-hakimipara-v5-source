import test from 'node:test';
import assert from 'node:assert/strict';
import {createWakeDelivery} from '../.runtime-ts/src/v5/wake-delivery.js';
import {PendingWakes} from '../.runtime-ts/src/v5/wake-ownership.js';
import {wakeInputTrigger} from '../.runtime-ts/src/v5/qq-inputs.js';
import {applyChatStyle} from '../.runtime-ts/src/bridge/v5-wake-reason.js';

const key='qq:group:141';
const noop=()=>{};
const lookup=reason=>Number(/@seq(\d+)$/.exec(reason)?.[1] || 0);

function fixture() {
  const gate=Promise.withResolvers(), delivered=[], events=[];
  const st={wakeTimes:[],wakeConfig:{},unread:[
    {seq:1,senderId:'A',messageId:'old'},{seq:2,senderId:'B',messageId:'other'},
  ]};
  let current=st;
  const send=createWakeDelivery({
    cfg:{},socialV2:{},getCurrentMode:()=> 'reserved2',getSocialV2State:()=>current,
    pendingWakeKeys:new PendingWakes(),isGroupMutedNow:()=>false,isSessionAllowedInCurrentMode:()=>true,
    log:noop,saveSocialV2State:noop,armPendingWakeLease:noop,disarmPendingWakeLease:noop,
    rollbackFactCheckAutoCooldown:()=>events.push('rollback'),clearPendingFactCheckCooldown:noop,
    wakeReasonSeq:lookup,extensionManager:{runHook:()=>gate.promise},
    deliverPrompt:async(k,text,opts)=>{delivered.push(opts.triggerSeq);},
  },()=>({isConversationBusyV2:()=>{events.push('busy');return false;},cancelReplyCheckV2:noop}),
  ()=>false,()=>({waitMs:0}),noop);
  return {st,delivered,events,send,reset(){current=structuredClone(st);},
    resume(){gate.resolve({extraPrompts:[{text:'only for this wake'}]});}};
}

for(const [name,change] of Object.entries({
  removed:f=>f.st.unread.shift(),
  recalled:f=>{f.st.unread[0].recalled=true;},
  sender:f=>{f.st.unread[0].senderId='C';},
  replacement:f=>{f.st.unread[0].messageId='new';},
  reset:f=>f.reset(),
})){
  test('#367 first wake rechecks the pinned speaker after async extension: '+name,async()=>{
    const f=fixture();
    const waiting=f.send(key,'atMention@seq1');
    change(f);
    f.resume();
    await waiting;
    assert.deepEqual(f.events,['rollback']);
    assert.deepEqual(f.delivered,[]);
    assert.equal(f.st.pendingExtExtraPrompt,null);
    await f.send(key,'atMention',0,null,null,2);
    assert.deepEqual(f.delivered,[2]);
  });
}

test('#367 retry wins over explicit and reason, legacy unpinned delivery remains available',async()=>{
  for(const [retry,explicit,reason,expected] of [
    [{triggerSeq:1,count:1,firstWakeAt:1},2,'atMention@seq2',1],
    [null,2,'atMention@seq1',2],[null,0,'atMention@seq1',1],[null,0,'atMention',0],
  ]){
    const f=fixture();
    const waiting=f.send(key,reason,0,retry,null,explicit);
    f.st.unread.push({seq:3,senderId:'C'});
    f.resume();
    await waiting;
    assert.equal(wakeInputTrigger({retry,triggerSeq:explicit,wakeReason:reason},lookup),expected);
    assert.deepEqual(f.delivered,[expected||undefined]);
  }
});

test('#367 group affinity accepts senderId while preserving userId and private peer priority',()=>{
  const reads=[];
  const sqliteMemory={getMemberAffinity:(...args)=>{reads.push(args);return 50;}};
  for(const [session,ids] of [[key,{senderId:' A '}],[key,{userId:'B',senderId:'C'}],['qq:private:147',{senderId:'A'}]]){
    applyChatStyle({cfg:{},sqliteMemory},{reason:'atMention',key:session,lastIncomingMsg:{plain:'你好',...ids},
      st:{},scopedSt:{},recentHumanLines:[],resultPrompt:''});
  }
  assert.deepEqual(reads,[['141','A'],['141','B'],['private','147']]);
});
