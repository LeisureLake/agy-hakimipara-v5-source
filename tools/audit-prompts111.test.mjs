import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgyDailySchedule } from '../.runtime-ts/src/agy-daily-schedule.js';
import { createWakePromptAndScheduler } from '../.runtime-ts/src/bridge/wake-prompt-and-scheduler.js';
import { createWakeAndRoleHelpers } from '../.runtime-ts/src/bridge/social-v2-wake-and-role-helpers.js';
import { selectSnapshot, buildWakeText } from '../.runtime-ts/src/v5/qq-wake.js';
import { confirmDelivery } from '../.runtime-ts/src/v5/qq-prompt.js';
import { formatMultiDimAffectionPrompt } from '../.runtime-ts/src/affection-system.js';
import { buildTurnTtsPromptAndAutoVoicePlan } from '../.runtime-ts/src/group-enhancements.js';
import { buildOwnerProactiveOrAlarmPromptV2 } from '../.runtime-ts/src/v5/wake-scheduler-helpers.js';
import { DEFAULT_OWNER_PROACTIVE_SCHEDULE, normalizeOwnerProactiveState } from '../.runtime-ts/src/owner-proactive.js';

const key='qq:private:80001';
const time=Date.parse('2026-12-11T15:20:00+08:00');
test('#378 daily prompts only change on phase, edits, dates or forecast availability',async t=>{
  const rootDir=await mkdtemp(join(tmpdir(),'schedule111-'));
  t.after(()=>rm(rootDir,{recursive:true,force:true}));
  const schedule=createAgyDailySchedule({rootDir});
  schedule.updateConfig({enabled:true,injectInPrivate:true});
  function save(date,activity){
    schedule.saveDay(date,{date,dayTypeId:'chill',dayTypeName:'休息日',slots:[
      {start:'08:00',end:'17:30',activity},{start:'17:30',end:'22:00',activity:'看书'},
    ]});
  }
  save('2026-12-11','听歌');
  save('2026-12-12','散步');
  const line=(minute,compact=false)=>schedule.buildPromptInjection(key,time+minute*60000,{compact,stableSlot:true});
  assert.notEqual(schedule.buildPromptInjection(key,time),schedule.buildPromptInjection(key,time+60000));
  assert.equal(line(0),line(1));
  for(const compact of [true,false]){
    assert.equal(line(0,compact),line(1,compact));
    assert.match(line(0,compact),/08:00.*17:30.*听歌/);
    assert.match(line(130,compact),/看书/);
  }
  assert.doesNotMatch(line(219),/明天打算/);
  assert.match(line(220),/明天打算.*散步/);
  save('2026-12-11','排练');
  assert.match(line(0),/排练/);
  assert.match(line(1440),/散步/);
});

function context(t){
  const empty=()=>'', injection={buildPromptInjection:empty};
  const incoming={seq:1,userId:'80001',sender:'甲',plain:'继续',text:'继续',time};
  const st={key,agentToken:'fake',unread:[incoming],recentMessages:[incoming],wakeConfig:{triggers:{}},wakeTimes:[],sendTimes:[],
    activeTopics:[{text:'散步',lastMentionAt:time-57*60000}]};
  const peer={isSelf:false,userId:'80001',sender:'甲',time:time-57*60000,plain:'绘画'};
  const socialV2={conversations:new Map([[key,st],['qq:group:12345',{recentMessages:[peer]}]])};
  const cfg={ownerQQ:'80001',socialV2:{enabled:true,context:{privateReadGroupMemory:true},
    memoryV2:{enabled:true},affection:{injectPromptStyle:false},fastPath:{promptDiet:true,deltaSnapshot:true}}};
  const {formatMemoryV2}=createWakeAndRoleHelpers({getCfg:()=>cfg,selectHybridMemories:a=>a,sanitizeUntrustedText:s=>s});
  let activity='排练', clock=time;
  t.mock.method(Date,'now',()=>clock);
  const base={cfg,socialV2,allowed:()=>true,isAgyBackend:true,isCurrentSession:()=>true,canonicalV2Key:k=>k,
    api:{},getSocialV2State:()=>st,getSelfUserId:()=> '900',getSelfDisplayName:()=> '测试',describeAge:empty,
    noteModelMessagesV2:empty,buildWakeSnapshotV2:()=>({messages:[incoming],recent:[],readThroughSeq:1}),
    selfRefShownSessions:new Set(),hostLookupUsedKeys:new Set(),activeTurnReadOnlyLeases:new Map(),activeImageTaskLeases:new Map(),
    v2ToolEnabled:()=>true,getCurrentMode:()=> 'reserved2',isOwnerChatSessionKey:()=>false,isOwnerQqSessionKey:()=>true,
    resolveSessionRole:()=> '测试',roleForWake:()=>({text:'使用敬语',full:true}),selfIdentityTextV2:empty,isCliProcessIdentityBound:()=>true,
    extractContextQueryV2:()=>incoming.plain,formatMemoryV2,sharedMemory:injection,sqliteMemory:injection,
    lorebookManager:injection,companionState:{buildPromptLine:()=> '心情'+clock},
    agyDailySchedule:{buildPromptInjection:()=> '日程测试'+activity,getActiveStudioLinkText:empty},
    groupStyleManager:injection,refImageStore:{getStudioConfig:()=>({enabled:false}),listSummaries:()=>[],matchByText:()=>[]},
    ncmTogether:{getState:()=>({enabled:false})},ownerProactiveScheduler:{getOwnerProactiveSchedule:()=>DEFAULT_OWNER_PROACTIVE_SCHEDULE},
    getStickerEntries:()=>[],getVisibleStickerEntries:x=>x,resolveSessionPromptHintsV2:()=>({}),formatParticipationV2:empty,
    formatInitialPromptV2:empty,replyTimingV2:()=>({remainingQuietMs:0}),buildTimeSenseLine:empty,ensureOwnerProactiveState:()=>({}),
    findV2MessageBySeq:()=>incoming,log:empty};
  base.buildWakePromptV2=createWakePromptAndScheduler(base).buildWakePromptV2;
  const stats={conversationId:'a',rotationCount:0,convTurns:2};
  function send(minute,query='继续'){
    incoming.plain=incoming.text=query;
    clock=time+minute*60000;
    const opts={wakeReason:'private',triggerSeq:1};
    const turn={key,sessionId:'s',activeSessionStats:stats,opts,dietMeta:{},promptCharBudget:60000};
    const snapshot=selectSnapshot(base,turn,opts);
    const text=buildWakeText(base,turn,opts,snapshot,{},{preCachedImages:[]},{guidedWake:true,snapBlock:'SNAP'});
    snapshot.auditSections.snapshot='SNAP';
    confirmDelivery(base,turn,snapshot,text);
    return {text,audit:snapshot.auditSections,delta:snapshot.dietEligible};
  }
  return {send,st,peer,stats,cfg,edit:()=>{activity='散步'}};
}

test('#378 independent schedule and history survive minute changes and periodic full prompts, then reset on rotation',t=>{
  const {send,edit,stats,st,cfg}=context(t);
  const first=send(0).text;
  assert.match(first,/日程测试排练/);
  assert.match(first,/散步.*57分钟前/);
  for(let i=1;i<=12;i++){
    const reply=send(i);
    assert.doesNotMatch(reply.text,/日程测试|进行中的话题/);
    if(i===9)assert.equal(reply.delta,false);
  }
  edit();
  assert.match(send(13).text,/日程测试散步/);
  st.activeTopics[0].lastMentionAt=time;
  assert.match(send(14).text,/散步.*14分钟前/);
  assert.match(send(121).text,/已搁置/);
  stats.conversationId='b';
  assert.match(send(122).text,/日程测试/);
  cfg.socialV2.fastPath.deltaSnapshot=false;
  assert.match(send(123).text,/日程测试/);
});

test('#378 unchanged authorized group context is suppressed in output and audit; new messages and explicit requests refresh',t=>{
  const {send,peer}=context(t);
  assert.match(send(0).text,/最近活跃.*57分钟前/);
  const second=send(1);
  assert.doesNotMatch(second.text,/绘画/);
  assert.doesNotMatch(second.audit.legacyMemory,/绘画/);
  peer.time=time;
  assert.match(send(2).text,/绘画/);
  assert.match(send(3,'群里最近聊了什么？').text,/绘画/);
});

test('#379 disabled style keeps numeric fields, lock and streak only; no forced voice or carryover style',t=>{
  const fields={affinity:82,trust:20,intimacy:30,locked:true,streakDays:7};
  const line=formatMultiDimAffectionPrompt({...fields,includeHint:false});
  assert.match(line,/82.*20.*30.*🔒.*7天/);
  assert.doesNotMatch(line,/专属偏爱|态度指引/);
  assert.match(formatMultiDimAffectionPrompt(fields),/专属偏爱/);
  const {send}=context(t);
  const text=send(0).text;
  assert.doesNotMatch(text,/亲疏态度|好感度姿态/);
  const scheduler=createWakePromptAndScheduler({cfg:{}});
  const digest=scheduler.buildCarryoverDigestV2({recentMessages:[{seq:2,isSelf:true,plain:'旧称呼'}],unread:[]});
  assert.match(digest,/当前角色卡/);
  assert.doesNotMatch(digest,/变礼貌|完全一致的熟络口吻/);
  const voicePrompt=(spontaneousSpeak,needsVoice)=>buildTurnTtsPromptAndAutoVoicePlan({
    key,intentSniff:{needsVoice},cfg:{socialV2:{voice:{tts:{enabled:true,spontaneousSpeak}}}}
  });
  assert.equal(voicePrompt(false,false),'');
  for(const voice of [voicePrompt(true,false),voicePrompt(false,true)]){
    assert.match(voice,/qq_speak/);
    assert.doesNotMatch(voice,/撒娇|软糯/);
  }
});

test('#379 proactive and morning alarm respect companion opt-out, including prior event labels',t=>{
  const now=Date.parse('2026-12-11T08:10:00+08:00');
  t.mock.method(Date,'now',()=>now);
  const op=normalizeOwnerProactiveState({lastWokeUpAt:now-5000,lastChatTime:now-36000000});
  op.recentProactiveEvents=[{category:'long_absence_miss',label:'久别想念与粘人撒娇',ts:now-60000}];
  const prompt=(reason,injectPrompt)=>buildOwnerProactiveOrAlarmPromptV2({key,reason,effBase:'',st:{recentMessages:[]},
    checkOwnerChat:()=>true,getOwnerProactiveSchedule:()=>DEFAULT_OWNER_PROACTIVE_SCHEDULE,ensureOwnerProactiveState:()=>op,
    sqliteMemText:'',sharedMemLine:'',companionState:{getSnapshot:()=>({config:{injectPrompt}})}});
  for(const reason of ['ownerMorningAlarm','proactiveCheck']){
    assert.doesNotMatch(prompt(reason,false),/作息质感|刚醒迷糊|当前生理作息|粘人撒娇|亲昵|轻柔/);
    assert.match(prompt(reason,true),/刚醒迷糊/);
  }
});
