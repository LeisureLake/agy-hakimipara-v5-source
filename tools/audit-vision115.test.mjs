import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {classifyWakeVision} from '../.runtime-ts/src/async-vision-backfill.js';
import {createImageCache} from '../.runtime-ts/src/bridge/v5-snapshot-images.js';
import {createWakeInputs} from '../.runtime-ts/src/v5/qq-inputs.js';
import {sniffWakePromptIntents} from '../.runtime-ts/src/v5/wake-intents.js';
import {resolveTurnReadOnlyPolicy} from '../.runtime-ts/src/v5/turn-access-policy.js';
import {createWakeMediaHints} from '../.runtime-ts/src/bridge/v5-wake-media-hints.js';
import {createImagegenGuard} from '../.runtime-ts/src/imagegen-guard.js';

const image = {userId:'41',receivedAt:1000,plain:'[图片]',media:[{kind:'image',url:'https://example.org/s.jpg'}],hasMedia:true};
const ask = {userId:'41',receivedAt:7000,plain:'@小猫 测试'};
test('#358 directed image structures, no cross-speaker or stale short followups',()=>{
  const check=(unreadMessages,wakeReason='atMention')=>classifyWakeVision({isGroup:true,wakeReason,unreadMessages}).explicit;
  assert.equal(check([{...image,plain:'@小猫',quotedMessageId:-1}]),true);
  assert.equal(check([image,{...ask,plain:'@小猫'}]),true);
  assert.equal(check([image,ask]),true);
  for(const row of [{...ask,userId:'42'},{...ask,receivedAt:61001},{...ask,receivedAt:999}])assert.equal(check([image,row]),false);
  assert.equal(check([image,ask],'probability'),false);
});
test('#358 external direct cold fallback respects user timeout and passive wake',()=>{
  const budget=(external,reason,fastPath={})=>createWakeInputs({
    cfg:{socialV2:{fastPath}},deps:{},isActiveExternalBackend:()=>external
  }).inputPlan('qq:group:1',{unread:[image,{...ask,userId:'42'}]},'',reason).image;
  assert.ok(budget(true,'atMention')>=1200);
  assert.equal(budget(false,'atMention'),250);
  assert.equal(budget(true,'probability'),250);
  assert.equal(budget(true,'atMention',{preCacheTimeoutMs:550}),550);
});
test('#358 identical image warm and quote share one load without leaking message ids across sessions',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'media115-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let calls=0;
  const cache=createImageCache({STATE_DIR:dir,findMessageMedia:()=>image.media,
    fetchMediaData:async()=>{calls++;return [{mimeType:'image/png',data:'YWJj'}];}});
  const key='qq:group:1',snapshot={messages:[{messageId:1},{messageId:2}]};
  const warm=cache.warmIncomingMediaForWake(key,1,image.media);
  const rows=await cache.preCacheWakeSnapshotImages(key,snapshot);
  await warm.done;
  assert.equal(calls,1);
  assert.deepEqual(rows.map(r=>r.messageId),[2]);
  assert.equal(warm.ready[0].messageId,1);
  assert.equal((await cache.preCacheWakeSnapshotImages(key,snapshot))[0].messageId,2);
  assert.equal(calls,1);
  await cache.preCacheWakeSnapshotImages('qq:group:2',snapshot);
  assert.equal(calls,2);
  // Same URL alone is not proof that a later, independent message is the original.
  await cache.preCacheWakeSnapshotImages(key,{messages:[{messageId:3}]});
  assert.equal(calls,3);
});
test('#381 creation vs redelivery and non-image requests',()=>{
  const sniff=plain=>sniffWakePromptIntents({unreadMessages:[{plain,userId:'41'}]});
  for(const text of ['那你再发个表格图给我们看看吧','做一张表格图','生成表格图','这张图是怎么发的，重新搞','制作一张数据对比图','再出一张','请重画'])
    assert.deepEqual(sniff(text).imageGenUserIds,['41'],text);
  for(const text of ['看看地图','发个截图','这是一种企图','重新搞数据库','我图图呢'])assert.equal(sniff(text).needsImageGen,false,text);
  assert.equal(sniff('我图图呢').needsImageDelivery,true);
});
test('#381 contextual direct wake preserves text lock, cooldown blocks generation before lease',()=>{
  const key='qq:group:42';
  const guard=createImagegenGuard({getConfig:()=>({sessionHourlyLimit:1}),getRootCfg:()=>({})});
  let provider='agy-native';
  const build=createWakeMediaHints({cfg:{socialV2:{sticker:{enabled:false}}},refImageStore:{imagegenGuard:guard,
    getStudioConfig:()=>({provider,proactiveStrategy:'contextual'}),matchByText:()=>[]},v2ToolEnabled:k=>['sendGeneratedImage','codexGenerateImage'].includes(k),
    agyDailySchedule:{getActiveStudioLinkText:()=>''}},()=>false,()=>({isAgyNativeStudio:true}));
  function hints(plain,reason='atMention'){
    const st={unread:[{userId:'41',plain}],recentMessages:[]};
    return build({key,reason,st,scopedSt:st,onDemandActive:true,contextQuery:plain,triggerUserId:'41'});
  }
  const soft=hints('你怎么看');
  const policy=resolveTurnReadOnlyPolicy({isGroup:true,intentSniff:soft.intentSniff});
  assert.equal(policy.enforceTextReadOnly,true);
  assert.ok(policy.allowedCategories.includes('imageGen'));
  assert.ok(!policy.allowedCategories.includes('music'));
  assert.equal(hints('你怎么看','probability').intentSniff.needsImageGen,false);
  assert.equal(hints('做一张表格图').intentSniff.needsImageGen,true);
  provider='vertex-gemini';
  assert.match(hints('做一张表格图').imageGenLine,/qq_codex_generate_image/);
  assert.equal(guard.reserve({sessionKey:key,callerUserId:'41'}).allowed,true);
  for(const text of ['做一张表格图','你怎么看']){
    const blocked=hints(text);
    assert.equal(blocked.imagegenAllowedForSession,false);
    assert.equal(blocked.intentSniff.needsImageGen,false);
    assert.match(blocked.imageGenLine,/禁止/);
  }
});

test('#381 savings preset only edits draft limits and retains tighter settings',async()=>{
  const root=new URL('../.runtime-ts/public/',import.meta.url);
  const script=await readFile(new URL('views/v5-studio-editor.js',root),'utf8');
  const html=await readFile(new URL('partials/05-persona-studio.html',root),'utf8');
  assert.match(html,/id="studioIgSavingsBtn"/);
  const form={};
  for(const id of ['CooldownSec','HourlyLimit','MemberDailyLimit','GlobalDailyLimit','PerGroupUserLimits'])
    form['studioIg'+id]={value:'0'};
  form.studioIgOwnerExempt={checked:false};
  form.studioIgSavingsBtn={addEventListener(event,fn){this[event]=fn;}};
  runInNewContext(script,{studioNode:id=>form[id],showConsoleToast:()=>{}});
  const limits=()=>Object.values(form).slice(0,4).map(v=>Number(v.value));
  assert.deepEqual(limits(),[0,0,0,0]);
  form.studioIgSavingsBtn.click();
  assert.deepEqual(limits(),[180,3,2,10]);
  form.studioIgCooldownSec.value='600';
  form.studioIgHourlyLimit.value='1';
  form.studioIgPerGroupUserLimits.value='*:42=0';
  form.studioIgSavingsBtn.click();
  assert.deepEqual(limits(),[600,1,2,10]);
  assert.equal(form.studioIgPerGroupUserLimits.value,'*:42=0');
  assert.equal(form.studioIgOwnerExempt.checked,false);
});
