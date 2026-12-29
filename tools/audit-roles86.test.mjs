import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createReplyTimers} from '../.runtime-ts/src/bridge/v5-scheduler-timers.js';
import {createWakeAndRoleHelpers} from '../.runtime-ts/src/bridge/social-v2-wake-and-role-helpers.js';
import {createBuiltinHakimiHeart} from '../.runtime-ts/src/memory/hakimi-heart-core.js';

function fixture(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'persona86-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return dir;
}
test('profile scope selects the current card and expands private names after a switch',t=>{
 const dir=fixture(t);
 for(const role of ['Guide','Tutor'])fs.writeFileSync(path.join(dir,role+'.md'),role+' {{user}}');
 let role='Guide';
 const env={ROLES_DIR:dir,resolveSessionRole:k=>k==='qq:private:12345'?role:'Tutor',sanitizeRoleName:x=>x,
  getCfg:()=>({ownerQQ:'12345'}),getRoleInjectMaxChars:()=>5000,getSocialV2:()=>({conversations:new Map()}),
  canonicalV2Key:k=>k,parsePlatformKey:()=>null,selectRoleText:(s,m,v)=>s.replace('{{user}}',v.userName)};
 const h=createWakeAndRoleHelpers(env);
 assert.match(h.currentRoleHint('qq:private:12345'),/Guide 主人/);
 assert.match(h.currentRoleHint('wechat:private:12345'),/Tutor 你/);
 role='Tutor';
 assert.match(h.currentRoleHint('qq:private:12345'),/Tutor 主人/);
 assert.match(createWakeAndRoleHelpers(env).currentRoleHint('qq:private:12345'),/Tutor 主人/);
});
test('private summaries honor the speaker and reject a late response after switching roles',async()=>{
 let role='Guide',prompt='',change=false;
 const timers=createReplyTimers({cfg:{semanticAux:{enabled:true}},resolveSessionRole:()=>role,
  semanticAux:{async chatJson(input){prompt=input.userPrompt;if(change)role='Teacher';return {summary:'OK'};}}});
 const summarize=()=>timers.compressPrivateSessionSummaryV2('qq:private:22',
  {recentMessages:Array.from({length:5},(_,seq)=>({seq,isSelf:true,text:'synthetic'}))},{isPrivateOverride:true});
 assert.equal(await summarize(),'OK');
 assert.match(prompt,/Guide: synthetic/);
 assert.doesNotMatch(prompt,/猫猫/);
 change=true;
 assert.equal(await summarize(),'');
});
test('heart API label survives while model-facing instructions are neutral',t=>{
 for(const modelFacing of [false,true]){
 const heart=createBuiltinHakimiHeart({stateDir:fixture(t)});
 const sessionKey='qq:private:30001',nowMs=Date.parse('2026-12-18T12:00:00+08:00');
 heart.handleCommand({sessionKey,isOwner:true,kind:'private',args:'开启',nowMs});
 heart.observeMessage({sessionKey,text:'今天出去摄影拍了好多照片',nowMs});
 heart.observeMessage({sessionKey,text:'明天还想继续摄影拍照',nowMs:nowMs+86400000});
 heart.updateConfig({share:true,dndEnabled:false,proactiveMuted:false});
 const result=heart.onBeforeWake({sessionKey,modelFacing,isOwnerSession:true,reason:'proactiveCheck',unreadCount:0,nowMs:nowMs+3*86400000});
 assert.match(result.extraPrompt,modelFacing?/情绪状态/:/哈基米之心/);
 }
});
import {createIncomingPreprocess} from '../.runtime-ts/src/bridge/incoming-preprocess.js';
import {segmentsToText} from '../.runtime-ts/src/bridge/v5-incoming-segments.js';
test('live QQ self mention uses the group card and falls back to account display name',async()=>{
 let card='测试群名片',count=0;
 const intake=createIncomingPreprocess({
  convKey:()=> 'qq:group:9',sessionTransportMap:new Map(),qqEntityIds:{groups:new Set()},
  modeAllowed:()=>true,ignoredSender:()=>false,getCurrentMode:()=> 'reserved2',reserve(){},waitForTurn:async()=>true,
  getSelfUserId:()=> '11',getSelfDisplayName:()=> '账号昵称',isSessionAllowedInCurrentMode:()=>true,
  resolveGroupMemberName:async(g,u)=>{assert.equal(g,9);assert.equal(u,'11');count++;return card;},
  extractMediaFromSegments:()=>[],segmentsToText,MAX_MEDIA_COUNT:5,log(){},readRoleState:()=>({}),
  pending:new Map(),getSocialV2State:()=>({}),rememberGroupMemberCard(){}
 });
 const event={message:[{type:'at',data:{qq:'11'}},{type:'text',data:{text:'你好'}}],self_id:11,group_id:9,user_id:12};
 const run=()=>intake('group',9,event,{socialV2:{enabled:true}},{liveOneBot:true});
 assert.match((await run()).plainContent,/@测试群名片/);
 card='';
 assert.match((await run()).plainContent,/@账号昵称/);
 assert.equal(count,2);
});
