import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {mentionSettings,checkMention} from '../.runtime-ts/src/v5/mention-guard.js';
test('#333 concurrent pure mentions, reset, exceptions, scope and manual release',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mention-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const at={type:'at',data:{qq:'70'}}, msg=[at];
 let n=0;
 const ask=(extra={},now=100)=>checkMention(root,{self_id:70,user_id:71,group_id:72,message:msg,message_id:++n,...extra},false,now);
 assert.equal(await ask(),null);
 await mentionSettings(root,{enabled:true,threshold:2,windowSec:4,cooldownSec:10,warning:'停一下',exemptOwner:true,exemptAdmin:true});
 assert.equal(await ask(),null);
 assert.equal(await ask({message:[at,{type:'text',data:{text:'你好'}}]}),null);
 assert.equal(await ask({sender:{role:'admin'},message:[at,at]}),null);
 assert.equal(await checkMention(root,{self_id:70,user_id:71,group_id:72,message:[at,at]},true,100),null);
 const rows=await Promise.all([ask(),ask(),ask()]);
 assert.deepEqual(rows,[null,'停一下','']);
 assert.equal(await ask({group_id:73}),null);
 assert.equal(await ask({self_id:75}),null);
 assert.equal(await ask({user_id:76}),null);
 assert.equal(await ask({message:'正文'}),'');
 assert.equal(await ask({message:'正文'},10200),null);
 const now=Date.now();
 assert.equal(await ask({},now),null);
 assert.equal(await ask({},now+5000),null);
 assert.equal(await ask({},now+5001),'停一下');
 const [entry]=(await mentionSettings(root)).blocked;
 await mentionSettings(root,{release:entry.key});
 assert.equal(await ask({},now+5002),null);
});
import {createOrderedIntake} from '../.runtime-ts/src/bridge/incoming-preprocess.js';
import {segmentsToText} from '../.runtime-ts/src/bridge/v5-incoming-segments.js';

test('#333 live QQ admission intercepts before enrichment, warns once and respects mute',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'intake-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 await mentionSettings(root,{enabled:true,threshold:2,windowSec:30,cooldownSec:90,warning:'请稍候',exemptOwner:true,exemptAdmin:true});
 const out=[];
 let enrich=0;
 const handle=createOrderedIntake({
   convKey:(_,id)=>'qq:group:'+id,sessionTransportMap:new Map(),qqEntityIds:{groups:new Set()},
   modeAllowed:()=>true,ignoredSender:()=>false,getCurrentMode:()=> 'reserved2',
   getSelfUserId:()=> '11',getSelfDisplayName:()=> '测试',isSessionAllowedInCurrentMode:()=>true,
   resolveGroupMemberName:async()=>{enrich++;return '测试';},sendToQQ:async(key,text)=>out.push([key,text]),
   extractMediaFromSegments:()=>[],segmentsToText,MAX_MEDIA_COUNT:5,log(){},readRoleState:()=>({}),
   pending:new Map(),getSocialV2State:()=>({}),rememberGroupMemberCard(){}
 },{stateDir:root,muted:key=>key==='qq:group:10',reserve(){},waitForTurn:async()=>true});
 for(const id of [9,10]){
   for(const seq of [1,2,3]){
    const event={message:[{type:'at',data:{qq:'11'}}],self_id:11,group_id:id,user_id:12,message_id:seq};
    const response=await handle('group',id,event,{socialV2:{enabled:true}},{liveOneBot:true});
    if(seq>1)assert.equal(response.handled,true);
   }
 }
 assert.deepEqual(out,[['qq:group:9','请稍候']]);
 assert.equal(enrich,2);
});
