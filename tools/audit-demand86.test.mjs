import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWakeCrossSessionMemoryBlock } from '../.runtime-ts/src/v5/wake-scheduler-helpers.js';

for(const key of ['qq:private:22','desktop:pet','wechat:private:22','qq:private:23']){
 test('ordinary wake never reads group material '+key,()=>{
  let reads=0;
  const conversations=new Map(Array.from({length:1000},(_,i)=>['qq:group:'+i,{get recentMessages(){reads++;return [{text:'group-only'}]}}]));
  const block=buildWakeCrossSessionMemoryBlock({key,cfg:{ownerQQ:'22',socialV2:{context:{privateReadGroupMemory:true}}},socialV2:{conversations},
   allowed(){reads++;return true},canonicalV2Key:k=>k,isOwnerQqSessionKey:k=>k==='qq:private:22',
   isOwnerPrivateSessionKey:k=>k==='qq:private:22',isOwnerMemorySession:key!=='qq:private:23',contextQuery:'聊个天',shortHistory:false});
  assert.equal(reads,0);assert.doesNotMatch(block,/group-only/);
 });
}
