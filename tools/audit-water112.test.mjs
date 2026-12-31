import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotAndNoticesRuntime } from '../.runtime-ts/src/bridge/social-v2-snapshot-and-notices.js';
import { confirmDelivery } from '../.runtime-ts/src/v5/qq-prompt.js';

const key = 'qq:group:42';
function fixture({ key = 'qq:group:42', large = [13], limit = 8, count = 20 } = {}) {
  const unread = Array.from({ length: count }, (_, i) => ({
    seq: i + 1, time: Date.now(), sender: '甲', text: large.includes(i + 1) ? '问'.repeat(900) : '行',
  }));
  const state = { key, unread, recentMessages: unread.slice(), lastReadThroughSeq: 0, lastUnreadSeq: count };
  const ports = {
    getSocialV2State: () => state,
    getCfg: () => ({ socialV2: { context: { wakeMessageLimit: limit, wakeRecentLimit: 1 } } }),
    compactModelMessage: ({ seq, text }) => ({ seq, text }),
    wakeReasonSeq: () => 0, v2ToolEnabled: () => true, getSelfUserId: () => '900',
    getSelfDisplayName: () => '测试', describeAge: () => '', canonicalV2Key: k => k,
  };
  const rt = createSnapshotAndNoticesRuntime(ports);
  function build(triggerSeq, snapshotLimit = 620) {
    const snap = rt.buildWakeSnapshotV2(key, { snapshotLimit, triggerSeq, wakeReason: 'atMention' });
    const json = JSON.stringify(snap);
    assert.ok(json.length <= snapshotLimit);
    assert.ok(!json.includes('_skippedUnreadMsgs'));
    assert.equal(snap.includedUnreadCount, snap.messages.length);
    assert.ok(snap.messages.length <= limit);
    const seqs = snap.messages.map(m => m.seq);
    assert.deepEqual(seqs, [...new Set(seqs)].sort((a, b) => a - b));
    return snap;
  }
  function deliver(snap, intact = true) {
    const json = JSON.stringify(snap);
    confirmDelivery({
      ...ports, isCurrentSession: () => true, socialV2: { conversations: new Map([[key, state]]) },
      noteModelMessagesV2: rt.noteModelMessagesV2,
    }, { key, opts: { wakeReason: 'atMention' }, dietMeta: {} },
    { wakeState: state, wakeSnapshot: snap, auditSections: { snapshot: json } }, intact ? json : json.slice(0, -1));
    return rt.readThroughSeqV2(state);
  }
  return { build, deliver, state, rt };
}

test('#367 omitted trigger survives retries and a new anchor, recovers after a larger budget', () => {
  const { build, deliver, state, rt } = fixture();
  for (const seq of [13, 13, 16, 20]) {
    const snap = build(seq);
    assert.ok(snap.partial);
    assert.ok(snap.readThroughSeq < 13);
    assert.ok(!snap._skippedUnreadMsgs?.some(m => m.seq === 13));
    if (seq !== 13) assert.ok(snap.messages.some(m => m.seq === seq));
    assert.equal(deliver(snap), snap.readThroughSeq);
    assert.ok(!state.modelSeenSeqs.has(13));
    assert.throws(() => rt.requestedReadThroughSeqV2(state, { throughSeq: 13 }, true), { statusCode: 400 });
  }
  assert.equal(rt.acknowledgeMessagesV2(state, 12), 12);
  const recovered = build(20, 1800);
  assert.ok(recovered.messages.some(m => m.seq === 13));
  assert.equal(deliver(recovered), 20);
  assert.equal(rt.acknowledgeMessagesV2(state, 20), 8);
});

test('#367 a late confirmation cannot skip a newly protected trigger', () => {
  const { build, deliver, state } = fixture({ count: 30 });
  const old = build(29);
  assert.ok(old._skippedUnreadMsgs.some(m => m.seq === 13));
  build(13);
  assert.equal(deliver(old), 12);
  assert.ok(!state.modelSeenSeqs.has(13));
});

test('#367 multiple failed or truncated deliveries retain earlier triggers outside the tail', () => {
  const { build, deliver, state } = fixture({ large: [4, 13], count: 30 });
  build(4);
  deliver(build(13, 2000), false);
  const limited = build(28);
  assert.equal(limited.readThroughSeq, 3);
  assert.equal(deliver(limited), 3);
  for (const seq of [4, 13]) assert.ok(!state.modelSeenSeqs.has(seq));
  const restored = build(28, 3000);
  for (const seq of [4, 13, 28]) assert.ok(restored.messages.some(m => m.seq === seq));
  assert.equal(deliver(restored), 30);
});

test('#367 ordinary backlog still advances independently in a fresh session', () => {
  fixture({ large: [5] }).build(5);
  const { build, deliver } = fixture({ large: [], limit: 12 });
  const snap = build(18);
  assert.equal(snap.skippedOlderUnreadCount, 8);
  assert.equal(snap._skippedUnreadMsgs.length, 8);
  assert.equal(snap.messages[0].seq, 9);
  assert.equal(snap.partial, false);
  assert.equal(deliver(snap), 20);
});

test('#367 interleaved groups never claim undisplayed rows, even after acknowledgement and recovery', async () => {
  async function conversation(key, seq) {
    const {build,deliver,state,rt}=fixture({key,large:[seq]});
    const shown=new Set();
    let answers=0;
    for (const [trigger,limit] of [[seq,620],[16,620],[20,620],[20,2400]]) {
      const shot=build(trigger,limit);
      await Promise.resolve();
      for (const row of [...shot.messages,...shot.recent]) {
        if (row.seq===seq && !state.modelSeenSeqs?.has(seq)) answers++;
        shown.add(row.seq);
      }
      const through=deliver(shot);
      assert.deepEqual([...state.modelSeenSeqs].sort((a,b)=>a-b),[...shown].sort((a,b)=>a-b));
      if (limit===620) assert.ok(through<seq && !state.modelSeenSeqs.has(seq));
      else assert.equal(through,20);
    }
    assert.equal(answers,1);
    assert.equal(rt.acknowledgeMessagesV2(state,20),20);
    assert.equal(rt.acknowledgeMessagesV2(state,20),0);
    assert.equal(build(20,2400).messages.length,0);
  }
  await Promise.all([conversation('qq:group:42',13),conversation('qq:group:99',11)]);
});
test('#367 an ordinary skipped row becoming a trigger must block the cursor again',()=>{
  const {state,build,deliver}=fixture({large:[11]});
  assert.equal(deliver(build(20)),20);
  assert.ok(!state.modelSeenSeqs.has(11));
  const shot=build(11);
  assert.ok(shot.readThroughSeq<11);
  assert.ok(deliver(shot)<11);
});
