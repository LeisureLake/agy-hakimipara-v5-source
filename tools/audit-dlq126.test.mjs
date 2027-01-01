import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSqliteMemoryEngine} from '../.runtime-ts/src/memory-sqlite.js';

const scope='group:42';
const events=[{userId:'76543',text:'群成员正在学习音频分轨处理'}];
async function fixture(t){
  const stateDir=await mkdtemp(join(tmpdir(),'dlq126-'));
  const store=createSqliteMemoryEngine({stateDir,log(){}});
  t.after(async()=>{store.close();await rm(stateDir,{recursive:true,force:true,maxRetries:5});});
  const queue=(source=scope,body=source)=>store.enqueueDlq({scope:source,payload:{scope:body,events,maxEventId:6}}).id;
  const replay=(id,llmConsolidate)=>store.replayDlqItem(id,{llmConsolidate});
  return {store,queue,replay,stateDir};
}
test('#391 discarded, replayed and ambiguous tasks cannot resubmit chat data',async t=>{
  const {store,queue,replay}=await fixture(t);
  let calls=0;
  const model=async()=>({summary:'round '+(++calls)});
  const deleted=queue();
  store.discardDlqItem(deleted);
  assert.equal((await replay(deleted,model)).discarded,true);
  for(const id of [queue(''),queue('global'),queue(scope,'private:42'),queue('ext:group:42')]){
    assert.equal((await replay(id,model)).ok,false);
  }
  assert.equal(calls,0);
  const id=queue();
  assert.equal((await replay(id,model)).ok,true);
  await replay(id,model);
  assert.equal(calls,1);
  assert.equal(store.getWatermark(scope).processedBatches,1);
});
test('#391 simultaneous replays cannot overwrite a completed batch',async t=>{
  const {store,queue,replay}=await fixture(t);
  const id=queue();
  const held=Promise.withResolvers();
  const first=replay(id,()=>held.promise);
  const second=replay(id,async()=>({summary:'second'}));
  held.resolve({summary:'first'});
  await Promise.all([first,second]);
  assert.equal(store.getWatermark(scope).processedBatches,1);
  assert.equal(store.listDlq({status:'replayed'})[0].retryCount,1);
});
test('#391 an exact-scope watermark supersedes pending and in-flight batches but not legacy aliases',async t=>{
  const {store,queue,replay}=await fixture(t);
  store.setWatermark('qq:'+scope,{lastEventId:55});
  const held=Promise.withResolvers();
  let calls=0;
  const model=()=>{calls++;return held.promise};
  const first=replay(queue(),model);
  assert.equal(calls,1);
  store.setWatermark(scope,{lastEventId:8});
  store.saveGroupMemory({scope,summary:'fresh'});
  held.resolve({summary:'stale'});
  await first;
  await replay(queue(),model);
  assert.equal(calls,1);
  assert.equal(store.getGroupMemory(scope).summary,'fresh');
  assert.equal(store.listWatermarks({}).find(x=>x.scope===scope).processedBatches,1);
  assert.equal(store.listDlq({}).length,0);
});
test('#391 failed replay remains retryable, discarding while awaiting the model cancels commit',async t=>{
  const {store,queue,replay}=await fixture(t);
  const id=queue();
  assert.equal((await replay(id,async()=>{throw Error('offline')})).ok,false);
  const held=Promise.withResolvers();
  const pending=replay(id,()=>held.promise);
  store.discardDlqItem(id);
  held.resolve({summary:'must never be saved'});
  assert.equal((await pending).discarded,true);
  assert.equal(store.getGroupMemory(scope).summary,'');
  assert.equal(store.getWatermark(scope),null);
});

test('#391 replay claims the original source atomically and rolls back a failed summary write',async t=>{
  const {store,stateDir,queue,replay}=await fixture(t);
  const db=new DatabaseSync(join(stateDir,'memory-v2.sqlite'));
  try{
    const id=queue();
    const held=Promise.withResolvers();
    const pending=replay(id,()=>held.promise);
    db.prepare('UPDATE memory_dlq SET payload_json=? WHERE id=?')
      .run(JSON.stringify({scope,events:[{userId:'12345',text:'仅剩下另一位发言人'}],maxEventId:6}),id);
    held.resolve({summary:'redacted'});
    assert.equal((await pending).error,'dlq_source_changed_retry');
    assert.equal(store.getGroupMemory(scope).summary,'');
    db.exec("CREATE TRIGGER synthetic_fault BEFORE INSERT ON group_memories BEGIN SELECT RAISE(ABORT,'synthetic_fault'); END");
    const model=async()=>({summary:'approved'});
    assert.equal((await replay(id,model)).ok,false);
    assert.equal(store.getWatermark(scope),null);
    assert.equal(store.listDlq({})[0].id,id);
    db.exec('DROP TRIGGER synthetic_fault');
    assert.equal((await replay(id,model)).ok,true);
    assert.equal(store.getGroupMemory(scope).summary,'approved');
  }finally{db.close()}
});
test('#391 separate SQLite clients cannot both commit a pending replay',async t=>{
  const {store,stateDir,queue,replay}=await fixture(t);
  const other=createSqliteMemoryEngine({stateDir,log(){}});
  try{
    const id=queue();
    const held=Promise.withResolvers();
    const pending=replay(id,()=>held.promise);
    const first=await other.replayDlqItem(id,{llmConsolidate:async()=>({summary:'first'})});
    assert.equal(first.ok,true);
    held.resolve({summary:'late'});
    await pending;
    assert.equal(store.getGroupMemory(scope).summary,'first');
    assert.equal(store.getWatermark(scope).processedBatches,1);
    assert.equal(store.listDlq({status:'replayed'})[0].retryCount,1);
  }finally{other.close()}
});
