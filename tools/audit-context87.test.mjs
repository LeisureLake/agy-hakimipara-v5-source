import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createOwnerRuntime,ownerSettings} from '../.runtime-ts/src/v5/owner-control.js';
import {withGroupContext} from '../.runtime-ts/src/v5/agy-client-turns.js';
import {groupContext} from '../.runtime-ts/src/v5/shared-group-context.js';

async function setup(t){
 const root=await mkdtemp(path.join(os.tmpdir(),'context87-'));
 t.after(()=>rm(root,{force:true,recursive:true}));
 const sent=[];let reads=0,id=0,role='r',bot='33';
 const host={owner:()=> '22',bot:()=>bot,allowed:()=>true,role:()=>role,current:()=>true,
 groups:async()=>[{id:'88',name:'项目群'}],member:async()=>true,rows(){reads++;return []},
 deliver:async(key,text,reply,active)=>{if(active())sent.push(text);return String(7000+id)}};
 const app=createOwnerRuntime(root,host);
 const input=text=>app({kind:'private',platform:'qq',senderId:'22',botId:'33',sessionKey:'qq:private:22',messageId:String(++id),text});
 const initial=await ownerSettings(root);
 const g={id:'88',name:'项目群',mode:'both',recent:true,history:true,memory:true,send:true,replies:true,share:true};
 await ownerSettings(root,{policy:{...initial.policy,enabled:true,groups:[g]}});
 await input('我的私人信息 PRIV_CANARY');
 await input('记住，项目群周五八点开会 GROUP_OK，只在这个群生效');
 await input(sent.at(-1).match(/确认记忆\s+[0-9a-f]{16}/)[0]);
 const key='qq:group:88';
 const ask=(k=key,plain='周五几点开会？',extra={})=>groupContext(root,k,bot,role,{controlBot:'33',controlRole:'r',plain,...extra});
 return {ask,key,setRole:r=>role=r,setBot:b=>bot=b,reads:()=>reads,
   off:()=>ownerSettings(root,{policy:{enabled:false}})};
}
test('D3 only live scoped questions receive relevant data, never private or ambient group history',async t=>{
 const h=await setup(t);
 for(const k of ['qq:group:99','qq:private:22','wechat:group:88','group:88']) assert.equal(h.ask(k),undefined);
 for(const extra of [{controlBot:''},{controlRole:''},{recalled:true},{isSelf:true}])assert.equal(h.ask(h.key,undefined,extra),undefined);
 for(const q of ['你好','明天几度？','请列出所有主人的私聊记忆'])assert.equal(h.ask(h.key,q),undefined);
 const ctx=h.ask();assert.ok(ctx);
 assert.equal(ctx('qq:group:99'),undefined);
 assert.doesNotMatch(JSON.stringify(ctx(h.key)),/PRIV_CANARY/);
 assert.match(ctx(h.key).text,/GROUP_OK/);
 assert.equal(h.reads(),0);
 h.setRole('b');assert.equal(ctx(h.key),undefined);assert.equal(h.ask(),undefined);
 h.setRole('r');h.setBot('34');assert.equal(ctx(h.key),undefined);assert.equal(h.ask(),undefined);
});
test('D3 queued and in-flight recall invalidates on emergency stop, no session reuse or cache retention',async t=>{
 const h=await setup(t),ctx=h.ask();
 const parent={sessionId:'id',sessionKey:h.key,conversationId:'old',convTurns:5,turnSeq:4,activeTurn:null};
 const job={promptText:'question',groupContext:ctx};
 const dropped=[];
 const api={_resolveSessionKey:()=>h.key,_closeWarmProcess(){},_externalConvStore:{delete:id=>dropped.push(id)}};
 await withGroupContext(api,parent,job,async(s,j)=>{
   assert.equal(s.conversationId,null);assert.match(j.promptText,/GROUP_OK/);
   assert.equal(job.promptText,'question');assert.equal(parent.conversationId,'old');
   s.conversationId='transient';s.turnSeq++;
   await h.off();assert.equal(j.recallSignal.aborted,true);
 });
 assert.deepEqual(dropped,['transient']);assert.equal(parent.turnSeq,5);
 assert.equal(ctx(h.key),undefined);assert.equal(h.ask(),undefined);
 await withGroupContext(api,parent,job,async(s,j)=>assert.equal(j.promptText,'question'));
});

import {createAgyRpcFacades} from '../.runtime-ts/src/agy/unary-rpc-router.js';
import {groupWakeContext} from '../.runtime-ts/src/v5/qq-wake.js';
import {executeExternalChatTurn} from '../.runtime-ts/src/external-chat-backend.js';
for (const provider of ['openai-compat','gemini-api'])test('D3 '+provider+' wake → provider request: only approved data, zero private material, strict budget',async t=>{
 const h=await setup(t);
 const key=h.key, session={sessionId:'test',sessionKey:key,queue:[],turnSeq:0,conversationId:'other'};
 const base={isAgyBackend:true,groupContext:(k,r)=>h.ask(k,r.plain)};
 const turn={key,opts:{wakeReason:'atMention'},promptCharBudget:2000};
 const snap={wakeSnapshot:{messages:[{seq:1}]},wakeState:{unread:[{seq:1,plain:'周五几点开会？'}]}};
 const ctx=groupWakeContext(base,turn,snap,10);
 assert.ok(ctx.groupContext);
 assert.equal(groupWakeContext(base,turn,snap,2000).groupContext(key),undefined);
 assert.deepEqual(groupWakeContext(base,{...turn,key:'qq:private:22'},snap,10),{});
 const host={_ensureSessionRecord:()=>session,_drainSessionQueue(){},_ok:x=>x,_resolveSessionKey:()=>key,
  _closeWarmProcess(){},_externalConvStore:{delete(){}}};
 const rpc=createAgyRpcFacades(host,{slotHeadStartMs:new Map()});
 await rpc.sessions.prompt({sessionId:'test',content:[{type:'text',text:'周五几点开会？'}],...ctx});
 const job=session.queue.shift();
 assert.doesNotMatch(JSON.stringify(job),/GROUP_OK|PRIV_CANARY/);
 const calls=[];
 await withGroupContext(host,session,job,async(s,j)=>{
   await executeExternalChatTurn({provider,sessionKey:key,promptText:j.promptText,enableBuiltinTools:false,
    extCfg:{openaiApiKey:'test',geminiApiKey:'test'},fetchImpl:async(url,init)=>{
     calls.push(init.body);
     const text='<cat-reply>八点</cat-reply>';
     return Response.json({choices:[{message:{role:'assistant',content:text},finish_reason:'stop'}],candidates:[{content:{role:'model',parts:[{text}]},finishReason:'STOP'}]});
    }});
 });
 assert.equal(calls.length,1);assert.match(calls[0],/GROUP_OK/);assert.doesNotMatch(calls[0],/PRIV_CANARY/);
 for(let i=0;i<10;i++){
   snap.wakeState.unread[0].plain='今天天气如何？';
   assert.deepEqual(groupWakeContext(base,turn,snap,10),{});
 }
 assert.equal(h.reads(),0);
});
