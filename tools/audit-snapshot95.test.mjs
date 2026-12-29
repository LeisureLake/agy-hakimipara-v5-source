import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createConfigSnapshotManager} from '../.runtime-ts/src/config-snapshots.js';
import {atomicWriteJson,registerConfigSnapshotHook} from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';

function setup(t) {
  const dir=fs.mkdtempSync(join(tmpdir(),'config95-'));
  const file=join(dir,'config.json');
  fs.writeFileSync(file,JSON.stringify({version:1,unknown:'保留'}));
  const store=createConfigSnapshotManager({dataDir:dir,maxSnapshots:2});
  registerConfigSnapshotHook(file,store.captureBeforeWrite);
  t.after(()=>{registerConfigSnapshotHook('',null);fs.rmSync(dir,{recursive:true,force:true});});
  const read=target=>JSON.parse(fs.readFileSync(target,'utf8'));
  const snapshots=()=>fs.readdirSync(store.snapDir).sort().map(name=>read(join(store.snapDir,name)).config);
  return {file,store,read,snapshots,save:version=>atomicWriteJson.async(file,{version})};
}

function interceptFlush(t,fn) {
  const open=fs.promises.open.bind(fs.promises);
  t.mock.method(fs.promises,'open',async (...args)=>{
    const file=await open(...args);
    if(String(args[0]).includes('.hakimi-swap-')){
      const sync=file.sync.bind(file);
      file.sync=async()=>{await fn();await sync();};
    }
    return file;
  });
}

test('slow flush yields to timers, keeps config locked, then publishes the previous version',async t=>{
  const {save,file,read,snapshots}=setup(t);
  let ticks=0;
  interceptFlush(t,async()=>{
    const timer=setInterval(()=>ticks++,5);
    try {
      await delay(160);
      assert.equal(read(file).version,1);
      assert.throws(()=>atomicWriteJson(file,{version:99}),{code:'EBUSY'});
    } finally {clearInterval(timer);}
  });
  await save(2);
  assert.ok(ticks>=4);
  assert.equal(read(file).version,2);
  assert.deepEqual(snapshots(),[{version:1,unknown:'保留'}]);
  t.diagnostic(JSON.stringify({ticks}));
});

test('snapshot failure aborts the commit, removes staging and allows a later retry',async t=>{
  const {save,file,read,snapshots}=setup(t);
  let fail=true;
  interceptFlush(t,()=>{if(fail)throw Object.assign(Error('disk full'),{code:'ENOSPC'});});
  await assert.rejects(save(2),{code:'ENOSPC'});
  assert.equal(read(file).version,1);
  assert.deepEqual(snapshots(),[]);
  fail=false;
  await save(2);
  assert.equal(read(file).version,2);
});

test('corruption and external edits during backup cannot be silently replaced',async t=>{
  const {save,file,read}=setup(t);
  fs.writeFileSync(file,'{');
  await assert.rejects(save(2),/无法备份/);
  assert.equal(fs.readFileSync(file,'utf8'),'{');
  fs.writeFileSync(file,'{"version":1}');
  interceptFlush(t,()=>fs.writeFileSync(file,'{"version":3}'));
  await assert.rejects(save(2),{code:'EBUSY'});
  assert.equal(read(file).version,3);
});

test('async and legacy writes share deduplication, retention and valid snapshot records',async t=>{
  const {save,file,store,snapshots}=setup(t);
  store.captureBeforeWrite();
  await save(2);
  assert.equal(snapshots().length,1);
  atomicWriteJson(file,{version:3});
  await save(4);
  assert.deepEqual(snapshots(),[{version:2},{version:3}]);
  assert.equal(store.listSnapshots().length,2);
});
test('real bridge assembly retains asynchronous flush when binding the configuration hook',async t=>{
  const {createSemanticAndRolloverRuntime}=await import('../.runtime-ts/src/bridge/aux-runtime-wiring.js');
  const {file,save,read}=setup(t);
  registerConfigSnapshotHook('',null);
  const {dirname}=await import('node:path');
  const ROOT=dirname(file);
  const old=[globalThis.__hakimiConfigSnapshots,globalThis.__hakimiDecisionTrace];
  t.after(()=>{[globalThis.__hakimiConfigSnapshots,globalThis.__hakimiDecisionTrace]=old;});
  const {configSnapshots}=createSemanticAndRolloverRuntime({
    ROOT,STATE_DIR:join(ROOT,'state'),getCfg:()=>({}),getApi:()=>({}),getIsAgyBackend:()=>false,log(){}
  });
  let flushed=false;
  interceptFlush(t,async()=>{await delay(15);assert.equal(read(file).version,1);flushed=true;});
  await save(2);
  assert.equal(flushed,true);
  assert.equal(configSnapshots.listSnapshots().length,1);
  assert.equal(read(file).version,2);
});
