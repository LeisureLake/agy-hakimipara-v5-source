import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotAndNoticesRuntime} from '../.runtime-ts/src/bridge/social-v2-snapshot-and-notices.js';
import {createWakePromptAndScheduler} from '../.runtime-ts/src/bridge/wake-prompt-and-scheduler.js';
import {evaluateTurnMicroTactic} from '../.runtime-ts/src/turn-micro-tactics.js';

const key='qq:group:42';
function fixture(size=180){
 const unread=Array.from({length:20},(_,i)=>({seq:i+1,time:Date.now(),sender:i===12?'甲':'乙',userId:i===12?'100':'101',
   text:i===12?'联机游戏崩溃了怎么修'+'？'.repeat(size):'行'}));
 const st={key,unread,recentMessages:unread,lastReadThroughSeq:0,lastUnreadSeq:20,wakeConfig:{triggers:{}},wakeTimes:[],sendTimes:[]};
 const ports={getSocialV2State:()=>st,getCfg:()=>({socialV2:{context:{wakeMessageLimit:8,wakeRecentLimit:1}}}),
   compactModelMessage:({seq,text})=>({seq,text}),wakeReasonSeq:()=>0,v2ToolEnabled:()=>true,getSelfUserId:()=> '900',
   getSelfDisplayName:()=> '测试',describeAge:()=>'',canonicalV2Key:k=>k};
 const snap=createSnapshotAndNoticesRuntime(ports);
 return {ports,st,build:(snapshotLimit=620)=>snap.buildWakeSnapshotV2(key,{snapshotLimit,triggerSeq:13,wakeReason:'atMention'})};
}
test('#367 keep trigger 13 and never commit a hidden question',()=>{
 const {build}=fixture();
 for(const cap of [620,620,500,900]){
  const p=build(cap);
  assert.ok(p.messages.some(m=>m.seq===13));
  assert.ok(!p._skippedUnreadMsgs?.some(m=>m.seq===13));
  assert.equal(p.partial,p.readThroughSeq<20);
  assert.ok(JSON.stringify(p).length<=cap);
 }
 const huge=fixture(900).build();
 assert.ok(huge.readThroughSeq<13);
 assert.ok(!huge._skippedUnreadMsgs?.some(m=>m.seq===13));
});
function prompt(triggerSeq,reason='atMention',size=0){
 const {ports,st}=fixture(size); const ids=[];
 const empty=()=>'', injection={buildPromptInjection:empty};
 const scheduler=createWakePromptAndScheduler({...ports,cfg:{socialV2:{enabled:true,memoryV2:{enabled:true}}},selfRefShownSessions:new Set(),hostLookupUsedKeys:new Set(),activeTurnReadOnlyLeases:new Map(),activeImageTaskLeases:new Map(),
   getCurrentMode:()=> 'reserved2',isOwnerChatSessionKey:()=>false,isOwnerQqSessionKey:()=>false,resolveSessionRole:()=> '助手',
   roleForWake:()=>({text:'角色',full:true}),selfIdentityTextV2:empty,isCliProcessIdentityBound:()=>true,extractContextQueryV2:empty,
   formatMemoryV2:empty,sharedMemory:injection,sqliteMemory:{...injection,getMemberAffinity:(_,id)=>{ids.push(id);return 5}},
   lorebookManager:injection,companionState:{...injection,buildPromptLine:empty},agyDailySchedule:{...injection,getActiveStudioLinkText:empty},
   groupStyleManager:injection,refImageStore:{getStudioConfig:()=>({enabled:false}),listSummaries:()=>[],matchByText:()=>[]},
   ncmTogether:{getState:()=>({enabled:false})},ownerProactiveScheduler:{getOwnerProactiveSchedule:()=>({})},
   getStickerEntries:()=>[],getVisibleStickerEntries:x=>x,resolveSessionPromptHintsV2:()=>({}),formatParticipationV2:empty,
   formatInitialPromptV2:empty,replyTimingV2:()=>({remainingQuietMs:0}),buildTimeSenseLine:empty,ensureOwnerProactiveState:()=>({}),
   findV2MessageBySeq:(_,seq)=>st.unread.find(m=>m.seq===seq),log:empty});
 return {text:scheduler.buildWakePromptV2(key,reason,{triggerSeq}),ids};
}
test('#367 trigger before interjection owns affinity',()=>{
 for(const reason of ['atMention','probability']) assert.deepEqual(prompt(13,reason).ids,['100']);
 assert.deepEqual(prompt(999).ids,['101']);
});
test('#367 practical requests precede venting and banter',()=>{
 for(const [text,mode] of [['联机游戏崩溃了怎么修','help'],['这把我好菜，怎么配装','help'],['怎么打','help'],['今天我崩溃了','sad_stage1'],['你好菜','banter'],['今天阳光真好','chat']])
 assert.equal(evaluateTurnMicroTactic({latestText:text}).mode,mode,text);
});
test('#367 final prompt gives serious guidance',()=>{
 const {text}=prompt(13);
 assert.match(text,/认真问事/);
 assert.doesNotMatch(text,/装傻|已读乱回/);
 assert.doesNotMatch(prompt(20).text,/认真问事/);
});
