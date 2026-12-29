import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import * as runner from '../.runtime-ts/src/client-ls-runner.js';
import * as maintenance from '../.runtime-ts/src/client-ls-maintenance.js';
import {createClientConversationArchiver} from '../.runtime-ts/src/client-ls/conversation-archiver.js';
import {createSessionCatalog} from '../.runtime-ts/src/v5/client-session-catalog.js';
import {createSocialStateStorage,setupPersistence} from '../.runtime-ts/src/v5/social-state-storage.js';
import {createSlowWorkerPool} from '../.runtime-ts/src/slow-worker-pool.js';

test('D5 live archive policy requires a known legacy endpoint, preserving the bare v4 descriptor API',()=>{
  for (const item of [null, undefined, {}, {ideVersion:''}, {ideVersion:'unknown'}, {lsVersion:'custom'},
      {address:'loopback'}, {source:'future'}, {version:'2.41.0'}, {version:2.4}]) {
    assert.equal(maintenance.shouldDeferArchiveUntilIdle(item),true);
  }
  for(const item of [{version:'2.40.9'},{ideVersion:'2.39.0-beta'},{lsVersion:'1.90'}]){
    assert.equal(maintenance.shouldDeferArchiveUntilIdle(item),false);
  }
  const adapter = async () => { throw Error('must not dispatch'); };
  assert.equal(maintenance.shouldDeferArchiveUntilIdle({address:'offline'},adapter),false);
  for (const attributes of [{source:'explicit-host'},{source:'injected-transport'},{source:'future'},
      {source:undefined},{version:''},{lsVersion:'unknown'},{ideVersion:null}]) {
    assert.equal(maintenance.shouldDeferArchiveUntilIdle({address:'offline',...attributes},adapter),true);
  }
  assert.equal(runner.shouldDeferArchiveUntilIdle({}),false);
  for(const item of [null,{ideVersion:''},{ideVersion:'unknown'},{address:'loopback'}])
    assert.equal(runner.shouldDeferArchiveUntilIdle(item),true);
});

test('D5 unknown transport cannot archive or delete while running',async()=>{
  const events=[];
  let idle=false;
  const archive=createClientConversationArchiver({
    discoverClientLanguageServer:async()=>null,
    async callClientLsRpc(ep,method){
      const op=method.split('/').at(-1);events.push(op);
      if(op==='GetConversation')return {state:{runState:idle?'RUN_STATE_IDLE':'RUN_STATE_RUNNING'}};
      if(op==='UpdateConversation')return {conversationId:'session'};
      throw Error('unexpected operation');
    }
  });
  const ep={address:'local',source:'future'};
  assert.equal((await archive.archiveClientConversationOnEndpoint(ep,'session',{allowDeleteFallback:true})).ok,false);
  assert.ok(events.length);
  assert.equal(events.some(s=>/Update|Delete/.test(s)),false);
  idle=true;
  assert.equal((await archive.archiveClientConversationOnEndpoint(ep,'session')).ok,true);
  assert.equal(events.filter(s=>s.startsWith('Update')).length,1);
});

function catalog(data,ep={address:'test'}) {
  return createSessionCatalog({
    discoverClientLanguageServer:async()=>ep,
    callClientLsRpc:async(_,method)=>{
      if(method.endsWith('/GetUserStatus'))return {};
      if(data instanceof Error)throw data;
      return data;
    }
  });
}

test('D6 authorized catalog preserves array API and decodes nested and default-only responses',async()=>{
  const model={label:'Synthetic',modelId:'synthetic-test',modelOrAlias:{model:'alias'}};
  for(const data of [{clientModelConfigs:[model]},{response:{clientModelConfigs:[model]}},
    {defaultOverrideModelConfig:model},{response:{defaultOverrideModelConfig:model}}]){
    const result=await catalog(data).probeClientLsAvailableModels({force:true});
    assert.deepEqual(result,[{id:model.modelId,name:model.label}]);
  }
  for(const data of [{},{clientModelConfigs:[{...model,disabled:true}]},{defaultOverrideModelConfig:{...model,hidden:true}},
      {clientModelConfigs:[{...model,locked:true}],defaultOverrideModelConfig:model}])
    assert.deepEqual(await catalog(data).probeClientLsAvailableModels(),[]);
});

test('D6 diagnostics distinguish unavailable host, RPC failure and empty directory without logging payloads',async()=>{
  for(const [api,status] of [[catalog({},null),'unavailable'],[catalog(Error('private fixture')),'rpc_failed'],[catalog({}),'empty']]){
    const logs=[];
    assert.deepEqual(await api.probeClientLsAvailableModels({log:msg=>logs.push(msg)}),[]);
    assert.equal(logs.length,1);assert.match(logs[0],new RegExp(status));
    assert.doesNotMatch(logs[0],/private fixture/);
  }
});

test('D7 empty startup snapshots never prewarm a worker, real data still offloads and closes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'empty-bridge87-'));
  const pool=createSlowWorkerPool();
  const prior=globalThis.__qqCatFlushSocialV2State;
  t.after(async()=>{
    pool.close();globalThis.__qqCatFlushSocialV2State=prior;
    await rm(dir,{recursive:true,force:true});
  });
  const file=join(dir,'state.json');
  const {socialV2AsyncWriter:writer}=createSocialStateStorage(setupPersistence({socialV2File:file,slowWorkerPool:pool}));
  async function save(value){
    writer.schedule(value);
    await writer.flushAsync();
    assert.equal(await readFile(file,'utf8'),JSON.stringify(value,null,2)+'\n');
  }
  await save({paused:false,conversations:{}});
  assert.equal(pool.isWorkerAlive(),false);
  await save({paused:true,conversations:{},quarantinedConversations:{orphan:{}}});
  assert.equal(pool.isWorkerAlive(),true);
  await save({paused:false,conversations:{group:{recentMessages:[{plain:'synthetic'}]}}});
  pool.close();assert.equal(pool.isWorkerAlive(),false);
});
