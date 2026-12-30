import assert from 'node:assert/strict';
import test from 'node:test';
import {createSessionsAndLiveRoutes} from '../.runtime-ts/src/routes/sessions-and-live.js';
import {parseV2FastEnvelope} from '../.runtime-ts/src/v5/fast-envelope.js';

function scenario(fastPath,body={}) {
  const requests=[],responses=[],logs=[];
  const ctx={
    currentMode:'reserved2',dshReady:true,allowed:()=>true,modeAllowed:()=>true,
    cfg:{socialV2:{fastPath}},state:{sessions:{'qq:group:1':'first'}},social:{silentTurns:new Map()},
    log:s=>logs.push(s),appendActivity:s=>logs.push(s),resolveSessionRole:()=>'',selfIdentityTextV2:()=>'',ensureSession:async()=> 'first',
    getSocialV2State:()=>({agentToken:'token-test'}),
    buildV2TargetTokenHeader:(k,t,o)=>'【目标会话】'+k+' '+t+' '+(o?.readOnlyFastTurn?'只读':'qq_send_message'),
    activeTurnReadOnlyLeases:new Map(),
    deliverPrompt:async(key,prompt,opts)=>{requests.push({key,prompt,opts});return {ok:true};}
  };
  const route=createSessionsAndLiveRoutes(ctx);
  const run=(url)=>route({method:'POST'},{},new URL(url,'http://localhost'),{
    readBody:async()=>({key:'qq:group:1',text:'SECRET',message:'SECRET',...body}),
    sendJson:(r,status)=>responses.push({r,status}),
  });
  return {ctx,requests,responses,run,logs};
}
import { runControl,consolePolicy,markControlEvent } from '../.runtime-ts/src/v5/console-turn.js';
import { handleControl } from '../.runtime-ts/src/bridge/v5-envelope-context.js';
import { evaluateScopedMcpAccess } from '../.runtime-ts/src/v5/turn-access-policy.js';
import { _emitSessionEvent } from '../.runtime-ts/src/v5/agy-client-turns.js';
const key='qq:group:1', notice='/api/console/notify-ai', inject='/api/live/inject';
const tag='<cat-reply seq="0">你好</cat-reply>';
async function fixture(fastPath={enabled:true},path=notice,lease){
 const h=scenario(fastPath),leases=h.ctx.activeTurnReadOnlyLeases;
 if(lease)leases.set(key,lease);
 await h.run(path);
 const {opts,prompt}=h.requests[0],sent=[],flags={};
 const services={canonicalV2Key:k=>k,isCurrentSession:()=>true,v2SessionAllowed:()=>true,
  v2ToolEnabled:()=>true,shouldBlockSilentReply:()=>false,isOwnerChatSessionKey:()=>false,
  shouldAuditKey:()=>true,hasKnownTokenFragment:()=>!!flags.block,
  botPermissions:{evaluate:()=>({allowed:true})},
  sendMessagesV2:async(k,m)=>{if(flags.fail)throw Error('offline');sent.push([k,m]);return m;},
  recordSentMessagesV2:()=>{},acknowledgeMessagesV2:()=>assert.fail('ordinary unread touched')};
 const rpc={_sessions:new Map([['s',{eventSeq:0}]]),_desiredFollows:new Set(),_muxConsumers:[]};
 const event=()=>_emitSessionEvent.call(rpc,'s','turn/end',{turn:2}).payload;
 const controller=new AbortController();
 const run=f=>runControl('s',{...opts,recallSignal:controller.signal},f);
 const finish=(frame,text=tag,target=key,kind='completed')=>handleControl({services,frame,key:target,cfg:h.ctx.cfg,
   currentMode:'reserved2',socialV2:{}},()=>({ended:{reason:{kind},text},acknowledge:()=>{}}));
 return {h,opts,prompt,sent,flags,leases,run,event,finish,controller};
}
test('362.1/2 queued notice cannot consume ordinary events or grant actions; duplicate end delivers once',async()=>{
 const x=await fixture(), lease={expiresAt:Date.now()+60000};
 assert.equal(x.finish(x.event()),undefined);
 assert.equal(consolePolicy(x.leases,key,lease),lease);
 const hold=Promise.withResolvers(),started=Promise.withResolvers();
 const b=x.run(async()=>{started.resolve(x.event());await hold.promise;});
 const frame=await started.promise;
 assert.equal(consolePolicy(x.leases,key,lease).enforceActionGate,true);
 assert.equal(consolePolicy(x.leases,'qq:group:2',lease),lease);
 assert.equal(x.finish(x.event()),undefined);
 hold.resolve();await b;
 await Promise.all([x.finish(frame),x.finish(frame)]);
 assert.deepEqual(x.sent,[[key,['你好']]]);
 assert.equal(consolePolicy(x.leases,key,lease),lease);
 assert.equal(x.h.ctx.social.silentTurns.size,0);
});
test('362.3 both queued and running notices expire closed',async t=>{
 t.mock.timers.enable({apis:['Date'],now:10000});
 for(const enabled of [false,true]){
  const x=await fixture({enabled});
  await x.run(async()=>{const frame=x.event();t.mock.timers.tick(310000);await x.finish(frame);});
  await x.run(()=>assert.fail('late start'));
  assert.deepEqual(x.sent,[]);
 }
});
for(const reason of ['block','fail','abort','other','role','revoked','cancelled']){
 test('362.4 no delivery or ordinary ack on '+reason,async()=>{
  const x=await fixture();
  await x.run(async()=>{
   const frame=x.event(); x.flags[reason]=true;
   if(reason==='abort')x.controller.abort();
   if(reason==='role')x.h.ctx.resolveSessionRole=()=> 'changed';
   if(reason==='revoked')x.h.ctx.allowed=()=>false;
   if(reason==='fail')await assert.rejects(x.finish(frame),/offline/);
   await x.finish(frame,tag,reason==='other'?'qq:group:2':key,reason==='cancelled'?reason:'completed');
   await x.finish(frame);
  });
  assert.deepEqual(x.sent,[]);
 });
}
test('362.5 replacement lease survives old failed delivery',async()=>{
 const x=await fixture({enabled:false,scopedReadOnlyMcp:false},inject);
 const c={expiresAt:Date.now()+10000};
 await assert.rejects(x.run(async()=>{x.leases.set(key,c);throw Error('cancel');}),/cancel/);
 assert.equal(x.leases.get(key),c);
});
test('362.6 auto guide matches MCP for missing, expired, read and write',async()=>{
 for(const lease of [null,{expiresAt:1},{expiresAt:Date.now()+30000,enforceTextReadOnly:true},{expiresAt:Date.now()+30000}]){
  const x=await fixture({enabled:false,scopedReadOnlyMcp:'auto'},inject,lease);
  await x.run(async()=>{
   const policy=consolePolicy(x.leases,key,lease?.expiresAt>Date.now()?lease:null);
   const check=evaluateScopedMcpAccess({boundKey:key,requestedKey:key,toolName:'qq_send_message',turnPolicy:policy,scopedReadOnlyMcp:'auto'});
   assert.equal(check.allowed,/qq_send_message/.test(x.prompt));
  });
 }
});
test('362.7 plain, silent and malformed never fall into noAction handling',async()=>{
 for(const text of ['hello','<cat-silent/>','<cat-repl>','', 'hello','hello']){
  const x=await fixture();
  await x.run(async()=>{assert.ok(x.finish(x.event(),text) instanceof Promise);});
  assert.deepEqual(x.sent,[]);
 }
});
test('362.8 external fallback preserves one original delivery path',async()=>{
 for(const enabled of [false,true]){
  const x=await fixture({enabled,scopedReadOnlyMcp:false});
  await x.run(async()=>{const frame=x.event();frame.event.data.backend='gemini-api';await x.finish(frame);});
  assert.equal(x.sent.length,Number(enabled));
 }
});

test('ordinary queue preserves completion promise for immediate rotation (issue 30)',async()=>{
 const done=Promise.resolve();
 const returned=runControl('ordinary',{recallSignal:null},()=>done);
 assert.equal(returned,done);
 await returned;
});
