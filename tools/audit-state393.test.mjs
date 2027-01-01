import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRuntimeDb } from '../.runtime-ts/src/runtime-db.js';
import { createSocialV2Persistence } from '../.runtime-ts/src/bridge/social-v2-persistence.js';
import { recordWakeMessage } from '../.runtime-ts/src/bridge/v5-wake-inbox.js';
import { wakeSettlementDecision } from '../.runtime-ts/src/v5/wake-policy.js';

const key = 'qq:group:90210';
function isolated(t) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state393-'));
  const db = createRuntimeDb({ stateDir });
  const previous = globalThis.__qqCatFlushSocialV2State;
  t.after(async () => {
    globalThis.__qqCatFlushSocialV2State = previous;
    await db.close();
    await fs.promises.rm(stateDir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { stateDir, db };
}

test('offline sessions, deferred updates and prompt integrity survive an immediate exit together', async t => {
  const { stateDir, db } = isolated(t);
  const socialV2File = path.join(stateDir, 'social-v2.json');
  const initialPromptsFile = path.join(stateDir, 'initial-prompts.json');
  const socialV2 = { paused: false, conversations: new Map(), quarantinedConversations: new Map() };
  const persistence = createSocialV2Persistence({
    socialV2, socialV2File, initialPromptsFile, cfg: {}, runtimeDb: db, seenForwardIds: new Map(),
    canonicalV2Key: k => k, sessionTransportMap: new Map(), qqEntityIds: { groups: new Set(), friends: new Set() },
    readJsonSafe: name => JSON.parse(fs.readFileSync(name, 'utf8')),
    atomicWriteJson: (name, obj) => fs.writeFileSync(name, JSON.stringify(obj)),
    seedContactsCacheFromDisk() {}, defaultWakeConfigV2: () => ({ triggers: {} }),
    pickWakeTriggersV2: () => ({}), normalizeSpeakerIdsV2: () => [], refreshDefaultWakeConfigV2() {},
    rememberAgentToken() {}, ensureWakeableV2() {}, scheduleProactiveCheckV2() {},
  });
  fs.writeFileSync(initialPromptsFile, JSON.stringify({ [key]: 'example' }));
  persistence.loadInitialPrompts();
  assert.equal(persistence.initialPrompts.get(key).text, 'example');
  fs.writeFileSync(initialPromptsFile, '{broken');
  persistence.loadInitialPrompts();
  assert.equal(persistence.saveInitialPrompts(), false);
  assert.equal(fs.readFileSync(initialPromptsFile, 'utf8'), '{broken');
  fs.writeFileSync(socialV2File, JSON.stringify({ conversations: { [key]: { recentMessages: [], unread: [] } } }));
  persistence.loadSocialV2State();
  socialV2.conversations.get(key).unread.push({ seq: 1, text: 'pending' });
  persistence.saveSocialV2State({ defer: true, key });
  globalThis.__qqCatFlushSocialV2State();
  await new Promise(resolve => setImmediate(resolve));
  globalThis.__qqCatFlushSocialV2State();
  assert.equal(persistence.getPersistenceStats().fullCommits, 1);
  assert.equal(db.getSessionState(key).unread[0].text, 'pending');
  assert.equal(db.upsertSessionStatesBatch({}), 0);
  await db.close();
  assert.equal(db.upsertSessionStatesBatch({}), null);
});

test('historical exhausted pending rows retire once even when the first observer throws', t => {
  const { stateDir, db } = isolated(t);
  const ids = [1, 2].map(seq => db.enqueueTask({ taskType: 'vision_backfill', payload: { seq, key } }).id);
  const external = new DatabaseSync(path.join(stateDir, 'runtime.db'));
  try { external.exec("UPDATE task_queue SET attempts=max_attempts WHERE status='pending'"); }
  finally { external.close(); }
  assert.equal(db.claimNextTask(), null);
  const seen = [];
  const onExhausted = record => {
    seen.push(record.id);
    if (seen.length === 1) throw Error('synthetic observer');
    assert.equal(record.payload.key, key);
  };
  db.recoverStaleRunningTasks({ onExhausted });
  db.recoverStaleRunningTasks({ onExhausted });
  assert.deepEqual(seen.sort(), ids);
  assert.equal(db.getQueueStats().slow.failed, 2);
  assert.equal(db.completeTask(ids[0]), false);
});

test('vision enqueue errors persist failed status without dropping unread messages', () => {
  for (const [enqueueTask, expected] of [
    [() => ({ ok: false }), 'failed'],
    [() => { throw Error('locked'); }, 'failed'],
    [() => ({ ok: true }), 'queued'],
  ]) {
    const msg = { seq: 1, time: 1 };
    const st = { recentMessages: [], unread: [] };
    let saved;
    recordWakeMessage({
      cfg: { semanticAux: { enabled: true, backend: 'openai-compatible', openaiBaseUrl: 'https://offline.invalid' }, socialV2: { memoryV2: { enabled: false } } },
      runtimeDb: { enqueueTask }, checkOwnerChat: () => false,
      saveSocialV2State: () => { saved = st.unread[0].visionStatus; },
    }, () => ({}), () => {}, '', { st, msg, key, safeMedia: [{ kind: 'image', file: 'fixture.png' }] });
    assert.equal(saved, msg.visionStatus);
    assert.equal(st.unread[0], msg);
    assert.equal(saved, expected);
  }
});

test('a previous success cannot auto-ack a later ambiguous streaming delivery', () => {
  const outcome = { privateChat: false, sendToolSucceeded: true, preSleepWaitEnabled: false };
  assert.equal(wakeSettlementDecision(outcome), 'acknowledge');
  assert.equal(wakeSettlementDecision({ ...outcome, deliveryUnknown: true }), 'explicit');
});

test('console always scopes daily rankings, even with a legacy bare group key', async t=>{
  const {handleUsage} = await import('../.runtime-ts/src/v5/usage-diagnostics.js');
  const {db}=isolated(t);
  const group='group:41234', dm='private:41234';
  for(const sessionKey of [group,dm]) db.recordTokenTurn({sessionKey,inputTokens:15});
  assert.equal(db.queryDailyBill({sessionKey:group}).bySession.length,2);
  let response;
  const url=new URL('http://localhost/api/tokens/daily-bill?key='+group);
  const handled=await handleUsage({url,runtimeDb:db,req:{method:'GET',headers:{}},sendJson:x=>{response=x}});
  assert.equal(handled,true);
  assert.equal(response.totals.inputTokens,15);
  assert.deepEqual(response.bySession.map(row=>row.sessionKey),[group]);
});
