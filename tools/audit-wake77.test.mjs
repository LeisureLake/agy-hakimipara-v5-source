import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSocialV2WakeAndWaitRoutes} from '../.runtime-ts/src/routes/social-v2-wake-and-wait.js';
import {createQuickPoke} from '../.runtime-ts/src/bridge/v5-media-video.js';
import {createAccounting} from '../.runtime-ts/src/bridge/v5-lifecycle-accounting.js';
import {GOOGLE_OFFICIAL_PRICE_TABLE} from '../.runtime-ts/src/model-prices.js';

test('friend wake refresh failure retains legacy session counters and filters self, owner and duplicates',async()=>{
  let payload,refresh;
  const state={friendProactiveUnanswered:3,proactiveTimer:{},lastIncomingAt:5};
  const ctx={
    cfg:{allow:{private:['40004','50005']},socialV2:{proactive:{friendPrivateEnabled:true,
      friendPrivateConfigs:{'private:30003':{enabled:true}}}}},
    selfUserId:'10001',isOwnerChatSessionKey:key=>key.endsWith(':20002'),
    memContactsCache:{friends:['10001','20002','30003','40004','40004'].map(user_id=>({user_id,remark:'N'+user_id}))},
    getMemContactsCached:async flag=>{refresh=flag;throw new Error('offline');},
    socialV2:{conversations:new Map([['private:30003',state]])},
  };
  const route=createSocialV2WakeAndWaitRoutes(ctx);
  assert.equal(await route({method:'GET'},{},new URL('http://localhost/api/socialV2/friend-proactive?refresh=1'),
    {sendJson:value=>{payload=value;}}),true);
  assert.equal(refresh,true);
  assert.equal(payload.masterEnabled,true);
  assert.deepEqual(payload.availableFriends.map(x=>x.id).sort(),['40004','50005']);
  assert.equal(payload.items.length,1);
  assert.equal(payload.items[0].name,'N30003');
  assert.equal(payload.items[0].runtime.unanswered,3);
  assert.equal(payload.items[0].runtime.timerActive,true);
});

test('quick poke guard failure releases reservation, then a mock delivery records only one action',async()=>{
  const state={sendTimes:[],recentMessages:[],wakeConfig:{noActionCount:3}};
  const calls=[];
  let denied=true,saves=0;
  const {sendFastPokeV2}=createQuickPoke({
    cfg:{socialV2:{}},getBotForKey:()=>({raw:async(action,data)=>calls.push([action,data])}),
    getSocialV2State:()=>state,isOwnerChatSessionKey:()=>false,saveSocialV2State:()=>saves++,
    log:()=>{},appendActivity:()=>{},captureSendGuard:()=>()=>{if(denied) throw new Error('paused');},
  });
  await assert.rejects(sendFastPokeV2('private:30003'),/paused/);
  assert.deepEqual(state.sendTimes,[]);
  assert.deepEqual(calls,[]);
  assert.equal(saves,0);
  denied=false;
  const result=await sendFastPokeV2('private:30003');
  assert.equal(result.ok,true);
  assert.equal(calls.length,1);
  assert.equal(state.recentMessages[0].poke.targetId,'30003');
  assert.equal(state.sendTimes.length,1);
  assert.equal(state.wakeConfig.noActionCount,0);
  assert.equal(saves,1);
});

test('usage ledger resolves selected model, snake-case tokens and excludes empty turns',()=>{
  const rows=[],events=[],sessionModels=new Map(),errors=[];
  const {recordSessionUsage}=createAccounting({
    log:(...args)=>errors.push(args),runtimeDb:{recordTokenTurn:row=>rows.push(row)},
    reverse:new Map([['s','private:30003']]),
  },{
    rememberModel:(id,data)=>sessionModels.set(id,data),sessionModels,tokenLedger:{ingestEvent:event=>events.push(event)},
    priceTable:GOOGLE_OFFICIAL_PRICE_TABLE,nominalModel:()=>'fallback',
  });
  recordSessionUsage('s',{type:'model/selection',data:{model:'test-model',provider:'fixture'}});
  for(const usage of [{},{input_tokens:90,cache_read_tokens:10,output_tokens:23,thinking_tokens:4}])
    recordSessionUsage('s',{type:'assistant/message',data:{usage}});
  assert.deepEqual(errors,[]);
  assert.equal(events.length,3);
  assert.equal(rows.length,1);
  assert.equal(rows[0].sessionKey,'private:30003');
  assert.equal(rows[0].model,'test-model');
  assert.equal(rows[0].outputTokens,23);
  assert.equal(rows[0].cacheReadTokens,10);
  assert.equal(rows[0].reasoningTokens,4);
});
