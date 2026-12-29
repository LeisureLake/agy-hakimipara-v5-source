import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createOwnerRuntime,ownerSettings} from '../.runtime-ts/src/v5/owner-control.js';
test('local settings survive restart, require the correct account and cannot revive after shutdown',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'control86-'));
 t.after(()=>rm(root,{force:true,recursive:true}));
 let id='33',lookups=0;
 const sent=[];
 const host={owner:()=> '22',bot:()=>id,allowed:()=>true,role:()=> 'r',current:()=>true,
 groups:async()=>[{id:'88',name:'项目群'}],member:async()=>true,
 rows(){lookups++;return [{messageId:'12',text:'group-marker',time:Date.now(),controlBot:'33',controlRole:'r'}]},
 deliver:async(key,text,reply,active)=>{if(active())sent.push([key,text]);return '100'}};
 let app=createOwnerRuntime(root,host);
 const msg=(text,n)=>app({kind:'private',platform:'qq',senderId:'22',botId:'33',sessionKey:'qq:private:22',messageId:String(n),text});
 const initial=await ownerSettings(root);
 assert.equal(initial.policy.enabled,false);
 const g={id:'88',name:'项目群',mode:'both',recent:true,history:true,memory:true,send:true,replies:true,share:true};
 const enabled=await ownerSettings(root,{policy:{...initial.policy,enabled:true,groups:[g]}});
 assert.equal(enabled.policy.enabled,true);
 app=createOwnerRuntime(root,host);
 for(let i=0;i<1000;i++)await msg('hello',i);
 assert.equal(lookups,0);assert.deepEqual(sent,[]);
 await msg('查项目群最近十条',2001);
 assert.match(sent.at(-1)[1],/group-marker/);assert.equal(sent.at(-1)[0],'qq:private:22');
 id='44';await msg('查项目群最近十条',2002);assert.equal(lookups,1);id='33';
 await ownerSettings(root,{policy:{enabled:false}});
 await msg('查项目群最近十条',2003);assert.equal(lookups,1);
 assert.equal((await ownerSettings(root)).policy.groups.length,0);
 await assert.rejects(ownerSettings(root,{policy:enabled.policy}));
 assert.doesNotMatch(await readFile(path.join(root,'owner-control.json'),'utf8'),/group-marker/);
});

import {createTransport} from '../.runtime-ts/src/bridge/v5-qq-transport.js';
import {assembleIncomingCommandAndChatHandler} from '../.runtime-ts/src/bridge/incoming-command-and-chat-handler.js';
import {bindOwnerControl} from '../.runtime-ts/src/bridge/v5-owner-control-host.js';
async function integration(t) {
 const root=await mkdtemp(path.join(os.tmpdir(),'closed-loop86-'));
 t.after(()=>rm(root,{force:true,recursive:true}));
 const cfg={ownerQQ:'22',sendDelayMs:0,socialV2:{enabled:true}};
 const h={role:'r',allowed:true,muted:false,member:true,root,sent:[],rows:[],reads:0};
 let seq=100;
 const send=(type,id,segments)=>{
   const mid=++seq;
   h.sent.push({type,id,segments,text:segments.at(-1).data.text,mid});
   return {message_id:mid};
 };
 const bot={
  async getGroupMemberInfo(group,self){h.reads++;return h.member?{user_id:self,group_id:group}:null;},
  async getGroupList(){return [{group_id:88,group_name:'项目群'}];},
  async sendGroupMessage(id,segs){return send('group',id,segs);},
  async sendPrivateMessage(id,segs){return send('private',id,segs);},
 };
 const state={sessions:{}};
 const base={cfg,getBot:()=>bot,state,sessionPolicy:()=> 'ok',log(){},currentMode:'reserved2',
   isSessionAllowedInCurrentMode:()=>true,readRoleState:()=>({mode:'normal'}),
   KNOWN_AGENT_TOKENS:new Set(),EXTRA_PROTECTED_TOKENS:new Set(),hasKnownTokenFragment:()=>false,
   canonicalV2Key:key=>key,rememberSelfSentMessageId(){},turnNoticeTimes:new Map()};
 const transport=createTransport({policy:base,encode:base,delivery:base,notices:base});
 const chat={recentMessages:h.rows,unread:[]};
 const social={paused:false,conversations:new Map([['qq:group:88',chat]])};
 const sources={
  inboundRuntime:{...base,STATE_DIR:root,getSelfUserId:()=> '33',getCfg:()=>cfg,getCurrentMode:()=> 'reserved2'},
  inboundSessions:{sessionTransportMap:new Map(),qqEntityIds:{groups:new Set(),friends:new Set()}},
  inboundRoles:{resolveSessionRole:()=>h.role,readRoleState:base.readRoleState},
  inboundSocial:{getSocialV2:()=>social},inboundWake:{getSocialV2State:()=>chat},inboundKnowledge:{},
  inboundMessages:{...base,convKey:(kind,id)=>'qq:'+kind+':'+id,allowed:()=>h.allowed,
    isGroupMutedNow:()=>h.muted,modeAllowed:()=>true,ignoredSender:()=>false,
    resolveReplyInfo:async()=>null,sanitizeDisplayName:x=>x},
  inboundDelivery:{sendToQQ:transport.sendToQQ},inboundMedia:{extractMediaFromSegments:()=>[],MAX_MEDIA_COUNT:4},
  bindings:{pending:new Map()},
 };
 const old=bindOwnerControl(sources);
 const handler=assembleIncomingCommandAndChatHandler(sources);
 const initial=await ownerSettings(root);
 assert.deepEqual(initial.available,[{id:'88',name:'项目群'}]);
 const grant={...initial.available[0],mode:'both',recent:true,history:true,memory:true,send:true,replies:true,share:true};
 await ownerSettings(root,{policy:{...initial.policy,enabled:true,groups:[grant]}});
 const event=(text,reply='')=>({post_type:'message',message_type:'private',self_id:33,user_id:22,message_id:++seq,
   sub_type:'friend',message:[...(reply?[{type:'reply',data:{id:String(reply)}}]:[]),{type:'text',data:{text}}]});
 assert.equal(await old('private',22,event('查项目群'),{liveOneBot:true}),false);
 h.run=async(text,reply)=>{
   const n=h.sent.length;
   await handler.handleIncoming('private',22,event(text,reply),cfg,{liveOneBot:true});
   return h.sent.slice(n);
 };
 h.add=(id,plain,fields={})=>h.rows.push({messageId:id,plain,time:Date.now(),controlBot:'33',controlRole:'r',...fields});
 h.transport=transport;
 h.social=social;
 return h;
}

test('assembled private intake -> guarded QQ group reply -> explicit receipt query',async t=>{
 const h=await integration(t);
 h.add(8,'visible');
 h.add(9,'other-bot',{controlBot:'44'});
 h.add(10,'other-role',{controlRole:'r2'});
 h.add(11,'deleted',{recalled:true});
 h.add(12,'old',{time:Date.now()-90000000});
 const [view]=await h.run('查项目群');
 assert.equal(view.id,22);
 assert.match(view.text,/visible/);
 assert.doesNotMatch(view.text,/other-bot|other-role|deleted|old/);
 const [preview]=await h.run('回复项目群第1条，说我八点到',view.mid);
 const confirm=preview.text.match(/确认发送 [a-f0-9]{16}/)[0];
 const [group,receipt]=await h.run(confirm);
 assert.equal(group.id,88);
 assert.deepEqual(group.segments,[{type:'reply',data:{id:'8'}},{type:'text',data:{text:'我八点到'}}]);
 assert.equal(receipt.id,22);
 assert.match(receipt.text,/平台已受理/);
 h.add(1001,'response',{controlReply:String(group.mid)});
 h.add(1002,'unrelated');
 assert.equal(h.sent.length,4);
 const [view2]=await h.run('看看他们怎么回的',receipt.mid);
 assert.match(view2.text,/response/);
 assert.doesNotMatch(view2.text,/unrelated/);
 await h.run(confirm);
 assert.equal(h.sent.filter(x=>x.type==='group').length,1);
});

test('revalidate membership, mute and recalled reference before group transport',async t=>{
 const h=await integration(t);
 h.add(8,'valid');
 const [view]=await h.run('查项目群');
 for(const disable of [()=>h.member=false,()=>h.muted=true,()=>h.rows[0].recalled=true]){
  const [preview]=await h.run('回复项目群第1条，说好',view.mid);
  const confirm=preview.text.match(/确认发送 [a-f0-9]{16}/)[0];
  disable();
  await h.run(confirm);
  h.member=true;h.muted=false;h.rows[0].recalled=false;
 }
 assert.equal(await h.transport.sendToQQ('qq:group:88','no guard',{ownerReplyId:'8',segments:[{type:'text',data:{text:'no guard'}}]}),false);
 assert.equal(h.sent.filter(x=>x.type==='group').length,0);
});

test('history keyword, paging, summary and memory only read explicitly authorized records',async t=>{
 const h=await integration(t);
 for(let i=1;i<=15;i++)h.add(i,'msg'+i);
 const [first]=await h.run('查项目群最近十条');
 const [second]=await h.run('下一页',first.mid);
 assert.doesNotMatch(second.text,/msg15/);
 assert.match(second.text,/msg5/);
 const [history]=await h.run('搜索项目群历史：msg12');
 assert.match(history.text,/msg12/);
 assert.doesNotMatch(history.text,/msg11/);
 const [summary]=await h.run('总结项目群今天讨论的结论');
 assert.match(summary.text,/本地摘要/);
 const [preview]=await h.run('记住，项目群天气晴，只在这个群生效');
 const confirm=preview.text.match(/确认记忆 [a-f0-9]{16}/)[0];
 await h.run(confirm);
 const [result]=await h.run('查项目群记忆');
 assert.match(result.text,/天气晴/);
 assert.equal(h.sent.filter(e=>e.type==='group').length,0);
 const before=await ownerSettings(h.root);
 assert.equal(before.memoryCount,1);
 await ownerSettings(h.root,{clearGroup:'88',version:before.policy.version});
 const [cleared]=await h.run('查项目群记忆');
 assert.doesNotMatch(cleared.text,/天气晴/);
 assert.equal((await ownerSettings(h.root)).memoryCount,0);
});

test('emergency shutdown cancels a queued message before the final transport check',async t=>{
 const h=await integration(t);
 const [draft]=await h.run('给项目群发：queued');
 const confirm=draft.text.match(/确认发送 [a-f0-9]{16}/)[0];
 const block=Promise.withResolvers();
 h.transport.rememberSendChain('qq:group:88',block.promise);
 const pending=h.run(confirm);
 try {
   for(let n=0;n<50 && !h.reads;n++)await new Promise(r=>setImmediate(r));
   assert.ok(h.reads);
   await ownerSettings(h.root,{policy:{enabled:false}});
 } finally {block.resolve();}
 await pending;
 assert.equal(h.sent.filter(e=>e.type==='group').length,0);
});

import {createGroupMemberAndReplyResolver} from '../.runtime-ts/src/bridge/group-member-reply-resolver.js';
test('later quotes never hydrate transient group views into private model history or reply cache',async t=>{
 const h=await integration(t);
 h.add(8,'GROUP_MATERIAL');
 const [view]=await h.run('查项目群');
 assert.match(view.text,/GROUP_MATERIAL/);
 for(const message of [view.text,view.segments]){
  const resolver=createGroupMemberAndReplyResolver({
   getBotForKey:()=>({getMessage:async id=>({message_id:id,user_id:33,message})}),
   segmentsToText:async()=>view.text, extractMediaFromSegments:()=>[],
  });
  const read=()=>resolver.resolveReplyInfo('private',22,view.mid,33,'qq');
  assert.equal(await read(),null);
  assert.equal(await read(),null);
  assert.doesNotMatch(JSON.stringify([...resolver.replyInfoCache.values()]),/GROUP_MATERIAL/);
 }
});
