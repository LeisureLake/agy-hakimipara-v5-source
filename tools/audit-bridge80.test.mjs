import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWakeTriggerAndDigestHelpers } from '../.runtime-ts/src/bridge/v5-scheduler-trigger.js';
import { createWakeSchedulerRuntime } from '../.runtime-ts/src/bridge/wake-scheduler-runtime.js';
import { createUsageLedger, createAccounting } from '../.runtime-ts/src/bridge/v5-lifecycle-accounting.js';
import { createLearner } from '../.runtime-ts/src/bridge/v5-mux-pending.js';

test('wake throttling preserves rolling boundaries and earliest expiry on unordered histories', () => {
  const wake = { maxWakePerMinute: 2, maxWakePerHour: 3 };
  const { wakeRateLimitV2 } = createWakeTriggerAndDigestHelpers({
    cfg: { socialV2: { wake } },
    isPrivateSessionKey: key => key.startsWith('private:'),
    isOwnerPrivateSessionKey: key => key === 'private:1',
  });
  const now = 9000000;
  const check = (ages, key = 'group:2', maxWakePerHour) => {
    const wakeTimes = Object.freeze(ages.map(age => now - age));
    return wakeRateLimitV2(key, 'anyMessage', { wakeTimes, wakeConfig: { maxWakePerHour } }, now).waitMs;
  };
  assert.equal(check([10, 60000, 3600000]), 0);
  assert.equal(check([10, 59999]), 1000);
  assert.equal(check([500, 43000]), 17500);
  assert.equal(check([500, 43000, 3570000]), 30500);
  assert.equal(check([0, 61000, 62000]), 60000);
  assert.equal(check([0, 61000, 62000], 'group:2', 4), 0);
  assert.equal(check([0, 10, 20, 30, 40], 'private:1'), 0);
  assert.equal(check([0, 10, 20, 30, 40], 'private:2'), 60000);
});

test('wake delays retain private custom windows and group follow-up semantics', () => {
  const wake = { privateMessageMergeWaitMs: 2800 };
  const scheduler = createWakeSchedulerRuntime({ cfg: { socialV2: { wake } } });
  const delay = (key, reason) => scheduler.resolveEffectiveMergeWaitMsV2(key, { waitMs: 5000 }, { reason, lastMessageText: '还没说完，' });
  for (const prefix of ['', 'qq:', 'wechat:']) {
    assert.equal(delay(prefix + 'group:1', 'direct:followup'), 1500);
    assert.equal(delay(prefix + 'private:1', 'private'), 2800);
  }
});

test('usage ledger accepts legacy and current fields without double counting an explicit zero', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ledger80-'));
  try {
    const rows = [];
    const ports = {
      getCfg: () => ({}), getApi: () => null, getIsAgyBackend: () => false,
      TOKEN_USAGE_FILE: join(root, 'journal.jsonl'), log() {},
      reverse: new Map([['s', 'private:2']]), learnerSessions: new Set(), getSlangLearnerSessionId: () => '',
      runtimeDb: { recordTokenTurn: row => rows.push(row) },
    };
    const ledger = createAccounting(ports, createUsageLedger(ports));
    const ingest = usage => ledger.recordSessionUsage('s', { type: 'assistant/message', data: { usage } });
    ingest({ inputTokens: 0, input_tokens: 777, cache_read_tokens: '10', cacheWriteTokens: 11, output_tokens: 2, thinking_tokens: 5 });
    ingest({ inputTokens: 4, input_tokens: 888, cacheReadTokens: 5, cache_write_tokens: 7, outputTokens: 8, reasoningTokens: 9 });
    ingest({ input_tokens: -1, outputTokens: 'invalid' });
    assert.deepEqual(rows.map(r => [r.sessionKey, r.inputTokens, r.cacheReadTokens, r.cacheWriteTokens, r.outputTokens, r.reasoningTokens]),
      [['private:2', 0, 10, 11, 2, 5], ['private:2', 4, 5, 7, 8, 9]]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('learner deltas retain per-session incremental and full text with no waiter in a sibling session', () => {
  const calls = [];
  const { handleLearnerSessionEvent } = createLearner({
    learnerSessions: new Set(['a', 'b']), learnerCollectors: new Map(),
    learnerWaiters: new Map([['a', [{ onDelta: event => calls.push(event) }]]]),
  });
  const push = (sessionId, data) => handleLearnerSessionEvent({ sessionId, event: { type: 'assistant/text_delta', data } });
  assert.equal(push('a', { delta: 'one', step: '1' }), true);
  assert.equal(push('b', { delta: 'unobserved' }), true);
  assert.equal(push('c', { delta: 'other' }), false);
  push('a', { delta: 'two', step: NaN });
  push('a', { fullText: 'replace' });
  assert.deepEqual(calls, [
    { delta: 'one', fullText: 'one', step: 1 },
    { delta: 'two', fullText: 'onetwo', step: 0 },
    { delta: '', fullText: 'replace', step: 0 },
  ]);
});

test('mixed QQ segments retain reply metadata while plain content omits quoted text', async () => {
  const { parseIncomingMessageSegments } = await import('../.runtime-ts/src/bridge/v5-incoming-segments.js');
  const out = await parseIncomingMessageSegments([
    { type: 'reply', data: { id: ' 42 ' } },
    { type: 'at', data: { qq: 123 } },
    { type: 'text', data: { text: 'hi' } },
    { type: 'markdown', data: { content: 'hi' } },
    { type: 'image' }, { type: 'record' }, { type: 'video' }, { type: 'file', data: { name: 'a' } },
    { type: 'at', data: { qq: 'all' } },
  ], { selfId: 9, resolveAtName: () => '朋友', resolveReply: id => ({ userId: 9, sender: '甲', text: id.trim() }) });
  assert.equal(out.quoteTargetIsSelf, true);
  assert.equal(out.quotedMessageId, '42');
  assert.equal(out.plainContent, '@朋友hi[图片][语音][视频][文件a]@全体成员');
  assert.equal(out.textContent, '[引用 甲：42]' + out.plainContent);
});
