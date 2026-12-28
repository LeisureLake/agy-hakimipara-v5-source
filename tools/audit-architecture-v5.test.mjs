import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPromptQueue } from '../.runtime-ts/src/bridge/qq-send-chain-and-prompt-queue.js';

function createPromptScheduler(promptQueues, dispatch) {
  return createPromptQueue({ promptQueues, isSessionAllowedInCurrentMode: () => true }, dispatch);
}
import { createTurnLifecycle } from '../.runtime-ts/src/v5/client-turn-lifecycle.js';
import { PendingWakes, captureWake } from '../.runtime-ts/src/v5/wake-ownership.js';
import { checkDelivery, wakeDecision } from '../.runtime-ts/src/v5/qq-turn.js';
import { createConfigSnapshotManager, MIGRATION_BUNDLE_FORMAT as format } from '../.runtime-ts/src/config-snapshots.js';

test('cancel handles expire on replacement, retry and close', async () => {
  let owner = true;
  const calls = [], turnState = {};
  const lifecycle = createTurnLifecycle({turnState, timeline:{}, archive:{bind(){}, current:()=>owner},
    callClientLsRpc:async (_, method, {cascadeId})=>calls.push([method.split('/').pop(),cascadeId])});
  lifecycle.bind({},'a');
  lifecycle.submitted();
  const old = turnState.cancelClientLs;
  owner = false;
  await old();
  assert.throws(lifecycle.submitted);
  lifecycle.detach();
  owner = true;
  lifecycle.bind({}, 'b');
  lifecycle.submitted();
  await old();
  const active = turnState.cancelClientLs;
  await Promise.all([active(),active()]);
  lifecycle.confirmed();
  assert.equal(lifecycle.phase(), 'stopping');
  lifecycle.close();
  await active();
  assert.equal(turnState.cancelClientLs,null);
  assert.deepEqual(calls,[['CancelCascadeInvocation','b']]);
});

test('withdraw a pending item immediately and preserve new work across a drain', async () => {
  const queues = new Map(), seen = [], gate = Promise.withResolvers();
  const scheduler = createPromptScheduler(queues, async (_,text,opts) => {
    seen.push(text);
    if (text === 'old') await gate.promise;
    return {ok:opts.beforeDispatch()};
  });
  const old = scheduler.deliverPrompt('a','old');
  const caller = new AbortController();
  const pending = scheduler.deliverPrompt('a','pending',{queueSignal:caller.signal});
  caller.abort(Error('withdraw'));
  await assert.rejects(pending,/withdraw/);
  assert.equal(queues.get('a').queue.length,0);
  scheduler.drainPromptQueue('a','reset');
  const fresh = scheduler.deliverPrompt('a','new');
  assert.deepEqual(seen,['old']);
  gate.resolve();
  await assert.rejects(old,/reset/);
  assert.deepEqual(await fresh,{ok:true});
  assert.deepEqual(seen,['old','new']);
  assert.equal(queues.size,0);
});

test('active caller cancellation reaches the dispatcher without aborting a sibling', async () => {
  const c = new AbortController();
  const scheduler = createPromptScheduler(new Map(),async (_,text,opts)=>{
    if (text==='wait') await new Promise(resolve=>opts.queueSignal.addEventListener('abort',resolve));
    return {ok:opts.beforeDispatch()};
  });
  const a = scheduler.deliverPrompt('key','wait',{queueSignal:c.signal});
  const b = scheduler.deliverPrompt('key','next');
  c.abort(Error('caller'));
  await assert.rejects(a,/caller/);
  await assert.rejects(scheduler.deliverPrompt('key','late',{queueSignal:c.signal}),/caller/);
  assert.deepEqual(await b,{ok:true});
});

test('skip only releases the wake it owns',()=>{
  const pendingWakeKeys = new PendingWakes(), key='a';
  let disarmed=0;
  const base = {pendingWakeKeys, currentMode:'reserved2', cfg:{}, socialV2:{}, dshReady:true,
    disarmPendingWakeLease:()=>disarmed++};
  const request = () => ({key,promptText:'',opts:{wakeReason:'private',ownsLease:captureWake(pendingWakeKeys,key)}});
  pendingWakeKeys.add(key);
  const first=checkDelivery(base,request());
  pendingWakeKeys.add(key);
  assert.equal(first.wakeBlocked(),true);
  first.skipWake();
  assert.equal(disarmed,0);
  assert.equal(pendingWakeKeys.has(key),true);
  checkDelivery(base,request()).skipWake();
  assert.equal(disarmed,1);
  assert.equal(pendingWakeKeys.size,0);
  assert.equal(wakeDecision('reserved2',true,true,'private'),'skip');
  assert.equal(wakeDecision('reserved2',false,true,'ownerEventAlarm'),'check-target');
});

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(),'architecture-v5-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('invalid formats and case collisions do not create backups or locks',t=>{
  const dataDir=scratch(t);
  const manager=createConfigSnapshotManager({dataDir});
  writeFileSync(join(dataDir,'config.json'),'{"prior":true}');
  const roles={'Card.md':'one','card.md':'two'};
  assert.throws(()=>manager.importMigrationBundle({format:'unknown',config:{}}));
  assert.throws(()=>manager.importMigrationBundle({format,config:{},roles}),/重名/);
  assert.deepEqual(readdirSync(dataDir),['config.json']);
  const result=manager.importMigrationBundle({format,config:{next:true},roles},{applyRoles:false});
  assert.equal(manager.exportMigrationBundle().config.next,true);
  assert.equal(manager.restoreSnapshot(result.backupId).config.prior,true);
  assert.equal(manager.exportMigrationBundle().config.prior,true);
});

test('invalid last target blocks recovery before earlier files are touched',t=>{
  const dataDir=scratch(t), config=join(dataDir,'config.json');
  const dir=join(dataDir,'.hakimi-import-pending');
  mkdirSync(dir);
  mkdirSync(join(dataDir,'slang.json'));
  writeFileSync(config,'{"keep":true}');
  writeFileSync(join(dir,'0.old'),'{}');
  writeFileSync(join(dir,'plan.json'),JSON.stringify({config,pid:2147483646,
    entries:[{name:'config',existed:true},{name:'slang',existed:false}]}));
  assert.throws(()=>createConfigSnapshotManager({dataDir}),/不是普通文件/);
  assert.equal(readFileSync(config,'utf8'),'{"keep":true}');
});
 
test('a later sender revokes an older cancel hook even after the later sender exits', async t => {
  const { archiveWriter } = await import('../.runtime-ts/src/client-ls-maintenance.js');
  const endpoint = {address:'fixture'}, calls=[];
  function open(name) {
    const archive=archiveWriter(async()=>({ok:true})), turnState={};
    const life=createTurnLifecycle({archive,turnState,timeline:{},callClientLsRpc:async()=>calls.push(name)});
    t.after(()=>{life.close(); archive.release();});
    life.bind(endpoint,'shared');
    life.submitted();
    return {archive,life,turnState};
  }
  const first=open('first'), late=first.turnState.cancelClientLs;
  const second=open('second');
  assert.equal(first.life.current(),false);
  await late();
  await second.turnState.cancelClientLs();
  second.life.close();
  second.archive.release();
  await late();
  assert.deepEqual(calls,['second']);
});

test('concurrent export waits for the writer and reads a coherent revision',async t=>{
  const { Worker } = await import('node:worker_threads');
  const { once } = await import('node:events');
  const dataDir=scratch(t);
  const manager=createConfigSnapshotManager({dataDir});
  const worker=new Worker(`
    const {workerData:dir,parentPort}=require('node:worker_threads');
    const {DatabaseSync}=require('node:sqlite');
    const {join}=require('node:path');
    const {writeFileSync}=require('node:fs');
    const db=new DatabaseSync(join(dir,'.hakimi-import.lock'));
    db.exec('BEGIN IMMEDIATE');
    writeFileSync(join(dir,'config.json'),'{"revision":2}');
    parentPort.postMessage('ready');
    setTimeout(()=>{
      writeFileSync(join(dir,'slang.json'),'{"revision":2}');
      db.close();
    },120);
  `,{eval:true,workerData:dataDir});
  t.after(()=>worker.terminate());
  await once(worker,'message');
  const bundle=manager.exportMigrationBundle();
  assert.equal(bundle.config.revision,2);
  assert.equal(bundle.slang.revision,2);
});
