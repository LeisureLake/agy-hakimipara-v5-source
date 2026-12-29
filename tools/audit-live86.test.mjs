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
for(const path of ['/api/live/inject','/api/console/notify-ai']){
 test(path+' fast group routes exclusively to the envelope consumer',async()=>{
  for(const scopedReadOnlyMcp of [true,'auto',false]){
   const h=scenario({enabled:true,scopedReadOnlyMcp});
   await h.run(path);
   assert.equal(h.requests.length,1);
   const {opts,prompt,key}=h.requests[0];
   assert.equal(key,'qq:group:1');
   assert.equal(opts.silent,false);
   assert.match(prompt,/<cat-reply>/);
   assert.match(prompt,/<cat-silent\/>/);
   assert.doesNotMatch(prompt,/qq_send_message|qq_reply/);
   assert.equal(h.ctx.social.silentTurns.size,0);
   assert.ok(h.logs.every(v=>!v.includes('SECRET')));
   assert.equal(parseV2FastEnvelope('<cat-reply>好的</cat-reply>').kind,'reply');
   assert.equal(parseV2FastEnvelope('<cat-silent/>').kind,'silent');
   assert.equal(parseV2FastEnvelope('<bad>'),null);
  }
 });
 test(path+' disabled tags respect a live read-only lease and tool-only fallback',async()=>{
  const writable=scenario({enabled:false,scopedReadOnlyMcp:false});
  await writable.run(path);
  assert.match(writable.requests[0].prompt,/qq_send_message/);
  assert.equal(writable.requests[0].opts.silent,true);
  const denied=scenario({enabled:false,scopedReadOnlyMcp:'auto'});
  await denied.run(path);
  assert.doesNotMatch(denied.requests[0].prompt,/qq_send_message|qq_reply|cat-reply/);
  denied.ctx.activeTurnReadOnlyLeases.set('qq:group:1',{expiresAt:Date.now()+5000,enforceTextReadOnly:true});
  await denied.run(path);
  assert.doesNotMatch(denied.requests[1].prompt,/qq_send_message|qq_reply/);
 });
 test(path+' no instruction delivery after permission loss or cancellation',async()=>{
  const h=scenario({enabled:true});
  h.ctx.modeAllowed=()=>false;
  await h.run(path);
  assert.equal(h.requests.length,0);
  const failed=scenario({enabled:true});
  failed.ctx.deliverPrompt=async()=>{throw Error('cancelled');};
  await failed.run(path);
  assert.equal(failed.responses[0].r.ok,false);
  assert.equal(failed.ctx.social.silentTurns.size,0);
 });
}

test('bound CLI receives canonical read-only scope without granting writes', async () => {
  const h = scenario({enabled:true});
  h.ctx.isCliProcessIdentityBound = () => true;
  h.ctx.buildV2TargetTokenHeader = k => '【目标会话】'+k+'\n\n';
  await h.run('/api/live/inject');
  assert.match(h.requests[0].prompt,/参数 key="qq:group:1"，可省略 token/);
  assert.doesNotMatch(h.requests[0].prompt,/qq_send_message|qq_reply|并带上会话令牌/);
  assert.match(h.requests[0].prompt,/<cat-reply>/);
});
