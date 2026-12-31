import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeculativePrompts } from '../.runtime-ts/src/bridge/v5-scheduler-prebuild.js';
import { selectWakeMemories } from '../.runtime-ts/src/bridge/v5-wake-context.js';
import { evaluateTurnMicroTactic } from '../.runtime-ts/src/turn-micro-tactics.js';
import { createWakeInputs } from '../.runtime-ts/src/v5/qq-inputs.js';

const key = 'qq:group:42';
const reason = 'atMention';
const no = () => false;
function fixture() {
  const unread = [
    { seq: 1, userId: '101', plain: '我好难过' },
    { seq: 2, userId: '100', plain: '我好难过' },
    { seq: 3, senderId: 100, plain: '我还是难过' },
    { seq: 4, userId: '101', plain: '行' },
  ];
  const st = { key, unread, recentMessages: unread, pendingWakeTriggerSeq: 2, lastUnreadSeq: 4 };
  const deps = {
    cfg: { socialV2: { sticker: { enabled: false } } }, deps: {}, getSocialV2State: () => st,
    resolveSessionRole: () => '', extractContextQueryV2: () => 'constant',
    isOwnerPrivateSessionKey: no, isOwnerQqSessionKey: no, checkOwnerChat: no,
    sqliteMemory: { buildPromptInjection: o => o.speakerId }, hashDietTextSig: () => '',
    isActiveExternalBackend: no, wakeReasonSeq: () => 0,
  };
  const spec = createSpeculativePrompts(deps);
  const build = () => spec.prebuildWakePromptBundleV2(key, reason, st);
  const select = triggerSeq => selectWakeMemories({ ...deps, ...spec }, {
    key, reason, st, scopedSt: st, triggerSeq, contextQuery: 'constant', activeRole: '', dietMeta: {}, sharedMemLine: '',
  });
  return { deps, st, build, select };
}
test('wake prebuild uses the triggering speaker after the timer clears its pending sequence', () => {
  const { st, build, select } = fixture();
  const bundle = build();
  st.pendingWakeTriggerSeq = 0;
  const turn = select(2);
  assert.equal(turn.specBundle, bundle);
  assert.equal(bundle.sqliteMemText, '100');
  assert.equal(turn.sqliteMemText, '100');
});
test('same query, length and tail cannot authorize a bundle for a different trigger', () => {
  const { build, select } = fixture();
  for (const seq of [1, 3]) {
    build();
    const turn = select(seq);
    assert.equal(turn.specBundle, null);
    assert.equal(turn.sqliteMemText, seq === 1 ? '101' : '100');
  }
});
test('distress only progresses with previous messages by this speaker up to the trigger', () => {
  const { select, st } = fixture();
  for (const seq of [2, 3]) {
    const turn = select(seq);
    assert.deepEqual(turn.recentHumanLines, seq === 2 ? ['我好难过'] : ['我好难过', '我还是难过']);
    assert.equal(evaluateTurnMicroTactic({
      latestText: turn.lastIncomingMsg.plain, recentHumanTexts: turn.recentHumanLines, isGroup: true,
    }).mode, seq === 2 ? 'sad_stage1' : 'sad_stage2');
  }
  st.recentMessages = st.unread.slice(-1);
  assert.deepEqual(select(2).recentHumanLines, ['我好难过']);
  assert.equal(select(99).lastIncomingMsg.userId, '101');
  st.recentMessages = st.unread.map(({ seq, ...msg }) => msg);
  st.unread = [];
  assert.deepEqual(select(0).recentHumanLines, ['我好难过', '行']);
});
test('async prewarm is pinned before the microtask and a retry replaces a different trigger', async () => {
  const { deps, st } = fixture();
  deps.cfg.semanticAux = { enabled: true, embeddingEnabled: true };
  deps.sqliteMemory.recallAsync = async o => [{ id: o.ownerUid, lines: o.recentContext }];
  const inputs = createWakeInputs(deps);
  const prepTicket = {};
  inputs.prewarmWakeInputs(key, reason, st, prepTicket);
  st.pendingWakeTriggerSeq = 0;
  const first = inputs.takeWakeInputs(key, { wakeReason: reason, triggerSeq: 2, prepTicket }, st, 8000);
  assert.deepEqual(await first.facts.task, [{ id: '100', lines: ['我好难过'] }]);
  st.pendingWakeTriggerSeq = 2;
  inputs.prewarmWakeInputs(key, reason, st, prepTicket);
  st.pendingWakeTriggerSeq = 0;
  const retry = inputs.takeWakeInputs(key, { wakeReason: reason, retry: { triggerSeq: 1 }, prepTicket }, st, 8000);
  assert.deepEqual(await retry.facts.task, [{ id: '101', lines: ['我好难过'] }]);
});
