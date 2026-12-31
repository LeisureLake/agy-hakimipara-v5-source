import test from 'node:test';
import assert from 'node:assert/strict';
import {tryIdiom,reserveBuiltinCommands} from '../.runtime-ts/src/bridge/v5-incoming-commands.js';
import {createDirectReply} from '../.runtime-ts/src/bridge/v5-incoming-reply.js';

function fixture(enabled=true) {
  const plainContent='/成语 画蛇添足';
  const events=[],pending=new Map();
  const input={key:'qq:group:20001',plainContent,textContent:plainContent,replySegIds:[],quotedMetaList:[],
    cfg:{socialV2:{idiomAnalyzer:{enabled,enableOnlineLookup:false}}},ticket:{recalled:false},
    event:{user_id:10001},sender:'A',isOwner:false,st:{seq:3}};
  const runtime={prepareDirectReply:createDirectReply({
    readThroughSeqV2:st=>st.seq,sendToQQ:async key=>events.push(['send',key]),lastSendSucceeded:()=>true,
    recordSentMessagesV2:()=>{},acknowledgeMessagesV2:(_,seq)=>events.push(['ack',seq]),saveSocialV2State:()=>{}
  }),idiomHistoryStore:{addRecord:r=>events.push(['history',r.sessionKey,r.mode])},appendActivity:()=>{},
    pendingIdiomByKey:pending,saveSocialV2State:()=>{},scheduleWakeV2:key=>events.push(['wake',key])};
  return {input,runtime,pending,events};
}
test('local idiom delivery acknowledges only the sequence captured before dictionary lookup',async()=>{
  const {runtime,input,events}=fixture();
  const task=tryIdiom(runtime,input);
  input.st.seq++;
  assert.equal(await task,true);
  assert.deepEqual(events,[['send',input.key],['ack',3],['history',input.key,'local']]);
});
test('a recall during lookup consumes the trigger without delivery or history',async()=>{
  const {runtime,input,events}=fixture();
  const task=tryIdiom(runtime,input);
  input.ticket.recalled=true;
  assert.equal(await task,true);
  assert.deepEqual(events,[]);
});
test('disabled idiom path has no effects and owner model stays bound to the input group',async()=>{
  const off=fixture(false),on=fixture();
  on.input.isOwner=true;
  assert.equal(await tryIdiom(off.runtime,off.input),false);
  assert.deepEqual(off.events,[]);
  assert.equal(await tryIdiom(on.runtime,on.input),true);
  assert.deepEqual(on.events,[['history',on.input.key,'llm'],['wake',on.input.key]]);
  assert.equal(on.pending.get(on.input.key).word,'画蛇添足');
});

test('independent feature switches return disabled commands to the normal chain',()=>{
  for(const enabled of [true,false]) for(const sendExtractedVideo of [true,false]){
    const reserve=plainContent=>reserveBuiltinCommands({plainContent,idiomCfgEarly:{enabled},cfg:{socialV2:{tools:{sendExtractedVideo}}}});
    assert.deepEqual(reserve('/成语 水到渠成'),{isBuiltinIdiomSlash:enabled,isBuiltinVideoSlash:false});
    assert.deepEqual(reserve('/提取视频'),{isBuiltinIdiomSlash:false,isBuiltinVideoSlash:sendExtractedVideo});
  }
});
