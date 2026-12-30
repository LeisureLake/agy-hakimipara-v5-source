import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSend} from '../.runtime-ts/src/v5/social-send-preparation.js';
function send(messages,key='qq:private:900001'){
 const ctx={cfg:{socialV2:{fastPath:{scopedReadOnlyMcp:false}}},v2SessionAllowed:()=>true,v2ToolEnabled:()=>true,agentTokenOk:()=>true,currentMode:'reserved2',
   isOwnerChatSessionKey:()=>true,modeAllowed:()=>true,shouldBlockSilentReply:()=>false,
   getSocialV2State:()=>({sendTimes:[]}),resolveAgentTokenIdentity:()=>({key}),computeGapsV2:()=>[],
   botPermissions:{evaluate:()=>({allowed:true})},hasKnownTokenFragment:()=>false};
 return prepareSend({ctx,req:{headers:{'x-agent-token':'fixture'}},sendJson:r=>assert.fail(JSON.stringify(r))},
    {key,messages,throughSeq:23,replyToMessageId:-4});
}
test('direct QQ sends keep the bubble count, quote and watermark',()=>{
 const m=send('你好呀 || 已经弄好了||快来看');
 assert.deepEqual(m.messages,['你好呀\n已经弄好了\n快来看']);
 assert.equal(m.body.throughSeq,23);assert.equal(m.replyToMessageId,-4);
 assert.deepEqual(send('["晚安||好梦","明天见"]','qq:group:456').messages,['晚安\n好梦','明天见']);
});
test('do not transform code, quoted operators, URLs, other channels or long pipe sequences',()=>{
 for(const s of ['a || b','x||y','请用 `a || b` 判断','链接 https://demo.invalid/a||b','甲|||乙','请看「||」符号']){
   assert.deepEqual(send(s).messages,[s]);
 }
 assert.deepEqual(send('你好||明天见','wechat:private:123').messages,['你好||明天见']);
});
