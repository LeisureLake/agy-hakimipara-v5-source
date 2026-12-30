import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createRuntimeDb } from '../.runtime-ts/src/runtime-db.js';
import { createSocialV2Persistence } from '../.runtime-ts/src/bridge/social-v2-persistence.js';
import { createResourceScope } from '../.runtime-ts/src/bridge/v5-resource-scope.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'runtime-lock-'));
  const runtimeDb = createRuntimeDb({stateDir:dir});
  const sql = runtimeDb.getRawDb();
  const holder = new DatabaseSync(runtimeDb.dbPath);
  const file = join(dir,'social-v2.json');
  const previous = globalThis.__qqCatFlushSocialV2State;
  const hooks = [];
  t.after(async()=>{
    holder.close();
    for (const storage of hooks) storage.flushSocialV2StateNow();
    globalThis.__qqCatFlushSocialV2State = previous;
    await runtimeDb.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  function start(paused) {
    const socialV2={paused, conversations:new Map(), quarantinedConversations:new Map()};
    const storage=createSocialV2Persistence({
      socialV2, runtimeDb, socialV2File:file, cfg:{}, seenForwardIds:new Map(),
      readJsonSafe:(path)=>JSON.parse(readFileSync(path,'utf8')),
      atomicWriteJson:(path,data)=>writeFileSync(path,JSON.stringify(data)),
      seedContactsCacheFromDisk(){},
    });
    hooks.push(storage);
    return {storage,socialV2};
  }
  return {runtimeDb,sql,holder,file,start};
}

test('session commit returns promptly, keeps its timeout and reloads the pending JSON within 2.5s',async t=>{
  const {runtimeDb,sql,holder,file,start}=fixture(t);
  sql.exec('PRAGMA busy_timeout=1234');
  runtimeDb.upsertSessionStatesBatch({}, {paused:false},Date.now()-150);
  holder.exec('BEGIN IMMEDIATE');
  const {storage}=start(true);
  const at=performance.now();
  storage.flushSocialV2StateNow();
  assert.ok(performance.now()-at < 500);
  assert.equal(sql.prepare('PRAGMA busy_timeout').get().timeout,1234);
  assert.equal(sql.isTransaction,false);
  assert.equal(runtimeDb.loadAllSessionStates().meta.paused,false);
  const json=JSON.parse(readFileSync(file,'utf8'));
  assert.equal(json.paused,true);
  assert.ok(json.pendingRuntimeAt>runtimeDb.loadAllSessionStates().updatedAt);
  holder.exec('ROLLBACK');
  const restart=start(false);
  restart.storage.loadSocialV2State();
  assert.equal(restart.socialV2.paused,true);
  restart.storage.flushSocialV2StateNow();
  assert.equal(runtimeDb.loadAllSessionStates().meta.paused,true);
  assert.equal(JSON.parse(readFileSync(file,'utf8')).pendingRuntimeAt,undefined);
  assert.equal(sql.prepare('PRAGMA busy_timeout').get().timeout,1234);
  assert.equal(sql.isTransaction,false);
});

test('a prior fallback does not override a newer SQLite commit on restart',t=>{
  const {runtimeDb,file,start}=fixture(t);
  const now=Date.now();
  runtimeDb.upsertSessionStatesBatch({}, {paused:true},now-10);
  writeFileSync(file,JSON.stringify({conversations:{},paused:false,pendingRuntimeAt:now-100}));
  utimesSync(file,new Date(now+3000),new Date(now+3000));
  const restart=start(false);
  restart.storage.loadSocialV2State();
  assert.equal(restart.socialV2.paused,true);
});

test('billing waits outside SQLite, preserves order and drains before storage shutdown',async t=>{
  const {runtimeDb,holder,sql}=fixture(t);
  const scope=createResourceScope();
  scope.register('storage',runtimeDb,()=>runtimeDb.close());
  sql.exec('PRAGMA busy_timeout=1357');
  holder.exec('BEGIN IMMEDIATE');
  const start=performance.now();
  for(let i=1;i<=20;i++)assert.equal(runtimeDb.recordTokenTurn({inputTokens:i},true),false);
  assert.ok(performance.now()-start<500);
  assert.equal(sql.prepare('PRAGMA busy_timeout').get().timeout,1357);
  assert.equal(sql.isTransaction,false);
  assert.equal(runtimeDb.queryDailyBill().totals.turns,0);
  const closing=scope.close();
  await pause(90);
  holder.exec('ROLLBACK');
  await closing;
  assert.equal(runtimeDb.getRawDb(),null);
  assert.equal(holder.prepare('SELECT sum(turns) n FROM token_daily_rollups').get().n,20);
  assert.equal(holder.prepare('SELECT sum(input_tokens) n FROM token_daily_rollups').get().n,210);
});

test('successful bill reset drops deferred rows and legacy writes remain synchronous',async t=>{
  const {runtimeDb,holder}=fixture(t);
  holder.exec('BEGIN IMMEDIATE');
  assert.equal(runtimeDb.recordTokenTurn({inputTokens:8},true),false);
  holder.exec('ROLLBACK');
  runtimeDb.resetTokenRollups();
  assert.equal(runtimeDb.recordTokenTurn({inputTokens:3}),true);
  await pause(100);
  assert.equal(runtimeDb.queryDailyBill().totals.inputTokens,3);
});
