import test from 'node:test';
import assert from 'node:assert/strict';
import { PendingWakes, captureWake, registerWake, releaseWake } from '../.runtime-ts/src/v5/wake-ownership.js';
import { wakeDecision, wakeDeliveryDecision, wakeSettlementDecision } from '../.runtime-ts/src/v5/wake-policy.js';
import { createWakeDelivery } from '../.runtime-ts/src/v5/wake-delivery.js';

const noop = () => {};
test('replacement, reset and cleanup invalidate only the corresponding settlement', () => {
  const keys = new PendingWakes(['a', 'b']);
  const old = captureWake(keys, 'a', true);
  const other = captureWake(keys, 'b', true);
  keys.delete('a');
  assert.equal(old(), true);
  keys.add('a');
  const current = captureWake(keys, 'a', true);
  old.dispose();
  keys.delete('a');
  assert.deepEqual([old(), current(), other()], [false, true, true]);
  current.dispose();
  assert.deepEqual([current(), other()], [false, true]);
  keys.clear();
  assert.equal(other(), false);
});

test('social decisions preserve target rules and settlement priority', () => {
  for (const reason of ['proactiveCheck', 'ownerEventAlarm', 'ownerMorningAlarm']) {
    assert.equal(wakeDecision('reserved2', false, true, reason), 'check-target');
    assert.equal(wakeDecision('reserved2', true, true, reason), 'skip');
    assert.equal(wakeDecision('chat', false, true, reason), 'skip');
  }
  assert.equal(wakeDecision('reserved2', false, true, 'private'), 'allow');
  const base = { privateChat: false, sendToolSucceeded: true, preSleepWaitEnabled: false };
  assert.equal(wakeSettlementDecision({ ...base, privateChat: true, hadExplicitMarkRead: true }), 'private');
  for (const key of ['hadExplicitMarkRead', 'hadExplicitWakeConfig', 'fastSilentPreBlocked']) {
    assert.equal(wakeSettlementDecision({ ...base, [key]: true }), 'explicit');
  }
  assert.equal(wakeSettlementDecision(base), 'acknowledge');
  assert.equal(wakeSettlementDecision({ ...base, preSleepWaitEnabled: true }), 'missing-config');
  assert.equal(wakeSettlementDecision({ ...base, sendToolSucceeded: false }), 'missing-config');
  assert.deepEqual([undefined, { queued: true }, { queued: true, skipped: true }, { ok: false }]
    .map(wakeDeliveryDecision), ['accepted', 'queued', 'rollback', 'rollback']);
});

function fixture() {
  const keys = new PendingWakes();
  const calls = [];
  const gate = Promise.withResolvers();
  const sleepUntil = '2040-01-01T00:00:00Z';
  const st = { wakeConfig: { sleepUntil }, wakeTimes: [], unread: [{ seq: 1 }] };
  const disarm = () => calls.push('disarm');
  const send = createWakeDelivery({
    pendingWakeKeys: keys, getCurrentMode: () => 'reserved2', socialV2: {}, cfg: {},
    getSocialV2State: () => st, isGroupMutedNow: () => false, isSessionAllowedInCurrentMode: () => true,
    log: noop, saveSocialV2State: noop, armPendingWakeLease: noop, disarmPendingWakeLease: disarm,
    rollbackFactCheckAutoCooldown: () => calls.push('rollback'),
    clearPendingFactCheckCooldown: () => calls.push('commit'),
    deliverPrompt(key, text, options) {
      releaseWake(keys, key, disarm, options.ownsLease);
      return gate.promise;
    },
  }, () => ({
    isConversationBusyV2: () => false, cancelReplyCheckV2: noop, setupSleepTimerV2: () => calls.push('sleep'),
  }), () => false, () => ({ waitMs: 0 }), () => calls.push('queued'));
  return { keys, calls, gate, st, sleepUntil, send };
}

test('own synchronous skip rolls back once without double disarm', async () => {
  const { calls, gate, send, st, sleepUntil } = fixture();
  const done = send('a', 'private');
  gate.resolve({ skipped: true });
  await done;
  assert.deepEqual(calls, ['disarm', 'rollback', 'sleep']);
  assert.equal(st.wakeConfig.sleepUntil, sleepUntil);
  assert.deepEqual(st.wakeTimes, []);
});

for (const result of ['reject', 'skip', 'queue', 'accept']) {
  test('released successor fences late delivery outcome: ' + result, async () => {
    const { keys, calls, gate, st, send } = fixture();
    const done = send('a', 'private');
    assert.deepEqual(calls, ['disarm']);
    const owns = registerWake(keys, 'a', noop);
    releaseWake(keys, 'a', noop, owns);
    st.wakeConfig.sleepUntil = 'successor';
    if (result === 'reject') gate.reject(new Error('late'));
    else gate.resolve({ skipped: result === 'skip', queued: result === 'queue' });
    await done;
    assert.deepEqual(calls, ['disarm']);
    assert.equal(st.wakeConfig.sleepUntil, 'successor');
    assert.equal(st.wakeTimes.length, 1);
  });
}
