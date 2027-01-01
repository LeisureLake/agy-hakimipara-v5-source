import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWakeText, selectSnapshot, startRecall } from '../.runtime-ts/src/v5/qq-wake.js';

function wake({ providerActive, memoryV2, explicit = false, dietEligible = true, visible = [2, 3, 4], rotatedReason } = {}) {
  const unread = [
    { seq: 1, time: 1, text: 'outside snapshot' },
    { seq: 2, time: 5, isSelf: true, text: 'self' },
    { seq: 3, time: 30, userId: 9, plain: 'trigger', text: 'raw' },
    { seq: 4, time: 20, userId: 8, text: 'later' },
  ];
  const calls = [];
  const dietMeta = {};
  let prompt;
  const text = buildWakeText({
    cfg: { socialV2: { memoryV2, fastPath: { simpleQuestionCompact: true } } },
    sqliteMemory: { episodes: { recall(query) {
      calls.push(query);
      return { explicit, block: 'previous' };
    } } },
    buildWakePromptV2(key, reason, options) { prompt = options; return 'body'; },
  }, { key: 'g', dietMeta, providerActive, rotatedReason }, { wakeReason: 'message' }, {
    wakeState: { unread },
    wakeSnapshot: { messages: visible.map(seq => ({ seq })), readThroughSeq: 4 },
    effectiveWakeTriggerSeq: 3,
    dietEligible,
    dietCursor: { lastEpisode: 'previous' },
    privateBudget: { tier: 'simple_question' },
    fast: { openaiQuickModel: 'small' },
  }, {}, { preCachedImages: [] }, { guidedWake: true, snapBlock: 'snapshot' });
  assert.equal(text, 'bodysnapshot');
  return { calls, dietMeta, prompt };
}

test('episode search uses the visible human trigger and earliest visible human timestamp', () => {
  const { calls, dietMeta, prompt } = wake();
  assert.deepEqual(calls, [{ key: 'g', query: 'trigger', speaker: '9', before: 20, fresh: false }]);
  assert.equal(dietMeta.episode, null);
  assert.equal(prompt.episodeLine, '');
  assert.equal(dietMeta.quickModel, 'small');
  assert.equal(wake({ dietEligible: false }).prompt.episodeLine, 'previous');
});

test('explicit recall survives deduplication and suppresses quick routing and compaction', () => {
  const { calls, dietMeta, prompt } = wake({ explicit: true, rotatedReason: 'rotation' });
  assert.equal(calls[0].fresh, true);
  assert.equal(prompt.episodeLine, 'previous');
  assert.equal(prompt.compactHistory, false);
  assert.equal(dietMeta.quickModel, undefined);
});

test('provider scopes, disabled recall and self-only snapshots never query episodes', () => {
  for (const options of [
    { providerActive: { context: 'scope' } },
    { memoryV2: { enabled: false } },
    { memoryV2: { groupEpisodes: false } },
    { visible: [2] },
  ]) assert.deepEqual(wake(options).calls, []);
});

function snapshotCase({ turns = 0, rotation = 1, reason = 'private', rotatedReason, row = {}, options = {} } = {}) {
  const cursor = { sessionId: 's', rotationCount: 1, awaitingBind: true, lastDeliveredSeq: 7, turnsSinceFull: turns };
  const message = { seq: 8, messageId: 'm', plain: '1+1等于几', text: '1+1等于几', ...row };
  const state = { _promptDietCursor: cursor, modelSeenSeqs: new Set([7]), unread: [message], lastUnreadSeq: 8, agentToken: 4 };
  let request;
  const snapshot = selectSnapshot({
    cfg: { socialV2: { fastPath: { dynamicPromptBudget: true } } },
    getSocialV2State: () => state,
    buildWakeSnapshotV2(key, params) { request = params; return { messages: [message] }; },
  }, {
    key: 'qq:private:123', sessionId: 's', rotatedReason,
    activeSessionStats: { conversationId: 'conv', convTurns: 1, rotationCount: rotation },
  }, { wakeReason: reason, ...options });
  assert.equal(cursor.lastDeliveredSeq, 7);
  return { cursor, snapshot, request };
}

test('snapshot binds only a delivered cursor of the same generation and refreshes after eight turns', () => {
  const current = snapshotCase({ turns: 7 });
  assert.equal(current.cursor.convId, 'conv');
  assert.equal(current.cursor.awaitingBind, false);
  assert.equal(current.request.minRecentAfterSeq, 7);
  assert.ok(!('deltaSeenSeqs' in current.request));
  const refresh = snapshotCase({ turns: 8 });
  assert.equal(refresh.request.minRecentAfterSeq, 0);
  assert.equal(refresh.request.deltaSeenSeqs, refresh.snapshot.wakeState.modelSeenSeqs);
  assert.equal(refresh.request.deltaAnchorRecent, Math.min(2, refresh.snapshot.privateBudget.maxRecentMessages));
  const stale = snapshotCase({ rotation: 2 });
  assert.equal(stale.cursor.awaitingBind, true);
  assert.equal(stale.request.minRecentAfterSeq, 0);
  for (const input of [{ rotatedReason: 'switch' }, { reason: 'bootstrap' }]) {
    const { request } = snapshotCase(input);
    assert.equal(request.minRecentAfterSeq, 0);
    assert.ok(!('deltaSeenSeqs' in request));
  }
});

test('private fast path excludes retries, quoted, recalled, forwarded and media messages', () => {
  assert.equal(snapshotCase().snapshot.privateBudget.tier, 'simple_question');
  for (const row of [{ replyTo: 'quote' }, { recalled: true }, { forwardIds: ['f'] }, { hasMedia: true },
    { isSelf: true }, { tail: 'different' }, { text: 'different' }]) {
    assert.equal(snapshotCase({ row }).snapshot.privateBudget, null);
  }
  const retry = snapshotCase({ options: { retry: { triggerSeq: 8 } } });
  assert.equal(retry.request.triggerSeq, 8);
  assert.equal(retry.snapshot.privateBudget, null);
});

test('prefetch requires a matching turn and images additionally require ordered message identity', () => {
  const { snapshot } = snapshotCase({ options: { triggerSeq: 8 } });
  const messages = snapshot.wakeSnapshot.messages;
  messages.push({ seq: 9, messageId: 'n' });
  const run = changes => startRecall({
    cfg: { semanticAux: { enabled: true, embeddingEnabled: true } },
    sqliteMemory: { recallAsync() {} },
    extractContextQueryV2: () => 'query',
    inputPlan: () => ({ access: 'local' }),
    recallWakeFacts: () => 'fresh facts',
    preCacheWakeSnapshotImages() {},
    cacheWakeImages: () => 'fresh images',
  }, {
    key: 'qq:private:123',
    early: changes === null ? null : { triggerSeq: 8, access: 'local', st: snapshot.wakeState, seq: 8, token: 4, query: 'query',
      messages, facts: 'old facts', images: 'old images', ...changes },
  }, { wakeReason: 'private' }, snapshot);
  assert.equal(run({}).recallTask, 'old facts');
  assert.equal(run({}).preCacheTask, 'old images');
  for (const changed of [null, { token: 5 }, { triggerSeq: 9 }, { seq: 9 }, { query: 'other' },
    { access: 'other' }, { st: { ...snapshot.wakeState } }]) {
    const tasks = run(changed);
    assert.equal(tasks.recallTask, 'fresh facts');
    assert.equal(tasks.preCacheTask, 'fresh images');
  }
  for (const previous of [messages.toReversed(), messages.slice(1), [{ seq: 8, messageId: 'changed' }, messages[1]]]) {
    const tasks = run({ messages: previous });
    assert.equal(tasks.recallTask, 'old facts');
    assert.equal(tasks.preCacheTask, 'fresh images');
  }
});
