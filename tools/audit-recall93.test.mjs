import assert from 'node:assert/strict';
import test from 'node:test';
import {
  watchWakeMessages, cancelPendingRowsByCorrection, isExplicitCorrectionCancelText, createMessageIntake,
} from '../.runtime-ts/src/v5/message-intake.js';
import { assemblePendingHandlers } from '../.runtime-ts/src/bridge/mux-pending-and-notices.js';

const row = (seq, userId) => ({ seq, userId, messageId: 'm' + seq });
const key = 'group:42';
function handlers(settlement, recall = {}) {
  return assemblePendingHandlers({
    settlement, recall, roam: {}, answers: {}, registration: {}, lookup: {}, requests: {},
    lifecycle: {}, fallback: {}, reply: {}, recovery: {}, fast: {}, learner: {}, tools: {}, completion: {},
  });
}

test('correction targets the question, not other turns with overlapping history', () => {
  const rows = [row(1, 'A'), row(2, 'B')];
  const a = watchWakeMessages(rows, 1);
  const b = watchWakeMessages(rows, 2);
  const fix = row(3, 'A');
  rows.push(fix);
  const concurrent = watchWakeMessages(rows, 3);
  let retry;
  a.addEventListener('abort', () => { retry = watchWakeMessages(rows, 1); });
  assert.equal(cancelPendingRowsByCorrection(rows, 'A', '刚才那个不算', fix.messageId), 1);
  assert.equal(a.aborted, true);
  for (const signal of [b, retry, concurrent, watchWakeMessages(rows)]) assert.equal(signal.aborted, false);
});

test('ordinary phrases do not cancel work, explicit correction still cancels', () => {
  for (const phrase of ['不对称图形怎么画', '等一下地铁要多久', '撤回消息会怎样', '等等于多少']) {
    assert.equal(isExplicitCorrectionCancelText(phrase), false, phrase);
  }
  for (const phrase of ['不对我说错了', '先别回', '刚才那个不算', '等等，我改一下']) {
    assert.equal(isExplicitCorrectionCancelText(phrase), true, phrase);
  }
});

test('real recall invalidates exposed prompts only and retry sees redacted history', () => {
  const a = { ...row(1, 'A'), text: 'PRIVATE', plain: 'PRIVATE', media: [{ url: 'PRIVATE' }] };
  const b = row(2, 'B');
  const st = { recentMessages: [a, b], unread: [a, b] };
  const exposed = watchWakeMessages(st.unread, 2);
  const safe = watchWakeMessages([b]);
  const { handleRecallNotice } = handlers({}, {
    convKey: () => key, canonicalV2Key: k => k,
    getSocialV2: () => ({ conversations: new Map([[key, st]]) }),
    replyInfoCache: new Map(), messageMediaStore: new Map(), seenForwardIds: new Map(),
    log() {}, saveSocialV2State() {},
  });
  const notice = { notice_type: 'group_recall', group_id: '42' };
  assert.equal(handleRecallNotice({ ...notice, message_id: 'unknown' }), false);
  assert.equal(exposed.aborted, false);
  assert.equal(handleRecallNotice({ ...notice, message_id: a.messageId }), true);
  assert.equal(exposed.aborted, true);
  assert.equal(safe.aborted, false);
  assert.doesNotMatch(JSON.stringify(st), /PRIVATE/);
  assert.equal(watchWakeMessages(st.unread, 2).aborted, false);
});

test('aborted group wake releases lease and replays pending work without acknowledging unread', () => {
  const events = [];
  const pendingWakeKeys = new Set([key]);
  const { handleTurnPostWakeSettlement } = handlers({
    getCfg: () => ({}), getCurrentMode: () => 'reserved2', getSocialV2: () => ({}),
    canonicalV2Key: k => k, activeTurnReadOnlyLeases: new Map(), hostLookupUsedKeys: new Set(),
    pendingWakeKeys, disarmPendingWakeLease: k => events.push(['release', k]),
    wakeConfigUpdatedKeys: new Set(), markReadCalledKeys: new Set(), wakeConfigMissCount: new Map(),
    replayPendingWakeReasonsV2: k => events.push(['replay', k]),
    getSocialV2State: () => ({ unread: [row(2, "B")] }), readThroughSeqV2: () => 2,
    acknowledgeMessagesV2: () => assert.fail('cancelled work marked read'),
  });
  handleTurnPostWakeSettlement({ key, ended: { reason: { kind: 'aborted', message: 'message recalled' } } });
  assert.deepEqual(events, [['release', key], ['replay', key]]);
  assert.equal(pendingWakeKeys.size, 0);
});

test('malformed private recall cannot interrupt delivery', () => {
  const interrupted = [];
  const intake = createMessageIntake({
    convKey: () => 'private:42', extensionManager: { interruptReplyDelivery: k => interrupted.push(k) },
  });
  intake.recallIncoming({ notice_type: 'friend_recall', user_id: 42 });
  assert.deepEqual(interrupted, []);
  intake.recallIncoming({ notice_type: 'friend_recall', user_id: 42, message_id: 'm1' });
  assert.deepEqual(interrupted, ['private:42']);
});
