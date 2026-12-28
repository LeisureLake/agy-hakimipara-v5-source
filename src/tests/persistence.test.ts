import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import * as roles from '../core/role-card.js';
import { createRuntimeDb } from '../core/runtime-db.js';
import { snapshot } from '../snapshot.js';
import { createMuxQueue } from '../core/mux-queue.js';
import { createSessionSlotRouter } from '../core/bridge/session-slot-router.js';
import { createRecallCoalescer } from '../core/memory/recall-coalescer.js';

test('all shipped roles keep their metadata, sections, prompts and filtering', async () => {
  const baseline: typeof roles = await import(pathToFileURL(resolve('compat/src/role-card.js')).href);
  const files = readdirSync('compat/roles').filter((n) => n.endsWith('.md'));
  assert.ok(files.length > 0);
  for (const name of files) {
    const raw = readFileSync(join('compat/roles', name), 'utf8');
    assert.deepEqual(roles.extractRoleMetadata(raw, name), baseline.extractRoleMetadata(raw, name));
    for (const mode of ['v1', 'v2']) {
      const macros = { charName: name, userName: '用户' };
      assert.equal(roles.selectRoleText(raw, mode, macros), baseline.selectRoleText(raw, mode, macros));
    }
    assert.deepEqual(roles.inspectRoleV2Filter(raw), baseline.inspectRoleV2Filter(raw));
  }
});
test('runtime.db preserves session, job and usage through upgrade and downgrade', async () => {
  const root = mkdtempSync(join(tmpdir(), 'v5-runtime-'));
  const old: typeof import('../core/runtime-db.js') = await import(
    pathToFileURL(resolve('compat/src/runtime-db.js')).href
  );
  const before = create('legacy', old.createRuntimeDb);
  function create(folder: string, open: typeof createRuntimeDb) {
    return open({ stateDir: join(root, folder, 'state') });
  }
  const key = 'qq:private:101';
  const value = { unread: [{ messageId: 'abc' }], custom: { unknownField: true } };
  try {
    writeFileSync(join(root, 'legacy', 'config.json'), '{}');
    before.upsertSessionStatesBatch({ [key]: value }, { mode: 'reserved2' });
    before.enqueueTask({ taskType: 'preview', payload: { text: '测试' }, dedupeKey: 'task-1' });
    before.recordTokenTurn({ sessionKey: key, outputTokens: 25 });
  } finally {
    before.close();
  }
  snapshot(join(root, 'legacy'), join(root, 'copy'));
  const copy = create('copy', createRuntimeDb);
  try {
    assert.deepEqual(copy.getSessionState(key), value);
    const job = copy.claimNextTask();
    assert.deepEqual(job?.payload, { text: '测试' });
    assert.ok(job);
    copy.completeTask(job.id, { delivered: true });
    copy.upsertSessionState('wechat:private:101', { topic: '独立会话' });
  } finally {
    copy.close();
  }
  const back = create('copy', old.createRuntimeDb);
  try {
    assert.deepEqual(back.getSessionState(key), value);
    assert.deepEqual(back.getSessionState('wechat:private:101'), { topic: '独立会话' });
    const { slow } = back.getQueueStats();
    assert.ok('completed' in slow);
    assert.equal(slow.completed, 1);
    assert.equal(back.queryDailyBill()?.totals.outputTokens, 25);
  } finally {
    back.close();
  }
});
test('reentrant mux dispatch starts only one consumer per session', async () => {
  const gate = Promise.withResolvers<void>(),
    log: string[] = [];
  type Packet = { payload: { sessionId: string }; id: string };
  const queue = createMuxQueue<Packet>(
    async (e) => {
      log.push(e.id);
      if (e.id === 'a') {
        queue.enqueue({ ...e, id: 'b' });
        await gate.promise;
      }
    },
    {
      onError() {
        assert.fail();
      },
    },
  );
  queue.enqueue({ payload: { sessionId: 'x' }, id: 'a' });
  queue.enqueue({ payload: { sessionId: 'y' }, id: 'c' });
  assert.deepEqual(log, ['a', 'c']);
  gate.resolve();
  await queue.flushAll();
  assert.deepEqual(log, ['a', 'c', 'b']);
  assert.equal(queue.getActiveLaneCount(), 0);
});
test('slot handoff and invalidation do not revive stale state', async () => {
  const router = createSessionSlotRouter({ getState: () => ({ sessions: {} }) });
  const key = 'qq:group:1';
  assert.equal(router.resolveSlotForTurn(key, { reason: 'fact_check', nowMs: 1 }), 'verify');
  assert.equal(router.resolveSlotForTurn(key, { reason: 'question', nowMs: 5 }), 'verify');
  router.recordHandoffSummary(key, 'verify', '  结果   123 ', 5);
  assert.equal(router.consumeHandoffSummaryLines(key, 100, 6).length, 1);
  assert.equal(router.consumeHandoffSummaryLines(key, 100, 7).length, 0);
  assert.equal(router.resolveSlotForTurn(key, { nowMs: 200000 }), 'chat');
  const cache = createRecallCoalescer<number>();
  const deferred = Promise.withResolvers<number[]>();
  const lookup = cache.buildKey(key, { text: 'test' });
  const pending = cache.run(lookup, () => deferred.promise);
  cache.invalidateScope(key);
  deferred.resolve([1]);
  await pending;
  assert.deepEqual(await cache.run(lookup, () => [2]), [2]);
});
