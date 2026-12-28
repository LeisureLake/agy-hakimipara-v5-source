import assert from 'node:assert/strict';
import { createStreamingHandler } from '../.runtime-ts/src/v5/mux-streaming.js';

async function probe(handler, mode) {
  const history = [],
    st = { unread: [{ seq: 12 }], sendTimes: [] },
    fastStreamStates = new Map(),
    wakeTimings = new Map([['id', { turn: 1, guidedWake: true }]]);
  const input = {
    frame: {
      sessionId: 'id',
      event: {
        type: 'assistant/text_delta',
        data: { turn: 1, fullText: '<cat-reply seq="12">在呢在呢喵～！今天想吃</cat-reply>' },
      },
    },
    key: 'qq:group:123',
    social: { silentTurns: new Map() },
    socialV2: { paused: mode === 'paused' },
    currentMode: 'reserved2',
    cfg: {},
    api: {},
  };
  const handlerFn = handler({
    log: (m) => history.push(m),
    appendActivity: (m) => history.push(m),
    fastStreamStates,
    activeTurnIds: new Map(),
    wakeTimings,
    nonSendToolCounts: new Map(),
    emptyPromiseRetriedKeys: new Set(),
    sendToolSucceededSessions: new Set(),
    pendingSendToolCalls: new Map(),
    botPermissions: { evaluate: () => ({ allowed: mode !== 'denied' }) },
    getSocialV2State: () => st,
    isOwnerChatSessionKey: () => false,
    isTurnAutoVoiceReserved: () => mode === 'voice',
    prewarmAutoVoiceV2: (k, t) => history.push(['voice', k, t]),
    isCurrentSession: () => true,
    v2SessionAllowed: () => true,
    v2ToolEnabled: () => true,
    shouldBlockSilentReply: () => false,
    shouldAuditKey: () => false,
    hasKnownTokenFragment: () => false,
    readThroughSeqV2: () => 12,
    canonicalV2Key: (k) => k,
    prepareBubble: (_, msg) => (mode === 'empty' ? '' : msg),
    markDispatch: async () => Date.now(),
    sendMessagesV2: async (k, text) => {
      history.push(['sent', k, text]);
      if (mode === 'failed') throw Error('outage');
      return text;
    },
    recordSentMessagesV2: (k, t) => history.push(['record', k, t]),
    emitFastReplyLive: (_, x) => history.push(x),
  });
  if (mode === 'closedStale') input.frame.event.data.fullText = '<cat-reply seq="12">好的</cat-reply>';
  handlerFn(input);
  if (mode === 'closedStale') st.unread.push({ seq: 13 });
  if (mode === 'pausedAfter') input.socialV2.paused = true;
  if (mode === 'duplicate') handlerFn(input);
  const live = fastStreamStates.get('id');
  await live?.chain;
  return { history, st, live };
}

for (const mode of [
  'normal',
  'paused',
  'voice',
  'empty',
  'denied',
  'failed',
  'closedStale',
  'pausedAfter',
  'duplicate',
]) {
  const { history, st, live } = await probe(createStreamingHandler, mode);
  const count = (name) => history.filter((x) => Array.isArray(x) && x[0] === name).length;
  const delivered = mode === 'normal' || mode === 'duplicate';
  assert.equal(count('sent'), Number(delivered || mode === 'failed'), mode);
  assert.equal(count('record'), Number(delivered), mode);
  assert.equal(count('voice'), Number(mode === 'voice'), mode);
  assert.equal(st.sendTimes.length, Number(delivered), mode);
  if (mode === 'failed') assert.ok(live.abortedBySendErr || live.abortedByPerm);
  if (mode === 'denied') assert.ok(live.abortedByPerm);
  if (mode === 'closedStale') assert.equal(live.queuedRawCount, 1);
  console.log('Passed', mode);
}
