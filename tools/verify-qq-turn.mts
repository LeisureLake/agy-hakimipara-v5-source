import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

type Loader = typeof import('../src/core/bridge/qq-send-chain-and-prompt-queue.js');
const root = fs.mkdtempSync(path.resolve('.runtime-ts/.qq-turn-'));
try {
  const archive = path.join(root, 'reference.tar');
  execFileSync('git', [
    '-C',
    '../agyhakimipara',
    'archive',
    '--format=tar',
    '--output=' + archive,
    commit,
    'src',
    'hooks',
    'public/views',
    'cat-workspace/.agents/plugins/qq-cat-runtime',
    'package.json',
  ]);
  execFileSync('tar', ['-xf', archive, '-C', root]);
  const old: Loader = await import(
    pathToFileURL(path.join(root, 'src/bridge/qq-send-chain-and-prompt-queue.js')).href
  );
  const current: Loader = await import(
    pathToFileURL(path.resolve('.runtime-ts/src/bridge/qq-send-chain-and-prompt-queue.js')).href
  );

  const baseline = await exercise(old);
  const actual = await exercise(current);
  assert.deepEqual(actual, baseline);
  console.log(
    'QQ queue matches tag',
    actual.keys.length,
    'API keys, stale state, changed turn, ordered prompts, fallback, receipts, cancellation and recovery',
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

async function exercise(mod: Loader) {
  const key = 'private:556677';
  const calls: string[] = [];
  let release = Promise.withResolvers<never[]>();

  const makeState = () => ({ agentToken: 'fixture', recentMessages: [], unread: [], lastUnreadSeq: 0 });
  let state = makeState();
  const pendingWakeKeys = new Set([key]);
  const promptQueues = new Map();
  const sent: unknown[] = [];
  const bot = {
    _connectionEpoch: 1,
    async sendPrivateMessage(id: number, segments: object[]) {
      sent.push(['private', id, segments]);
      return { message_id: sent.length };
    },
    async sendGroupMessage(id: number, segments: object[]) {
      sent.push(['group', id, segments]);
      return { message_id: sent.length };
    },
  };
  const dependencies = {
    SEND_TIMEOUT_MS: 500,
    KNOWN_AGENT_TOKENS: [],
    EXTRA_PROTECTED_TOKENS: [],
    sessionPolicy: () => 'active',
    hasKnownTokenFragment: () => false,
    log: () => {},
    getBot: () => bot,
    getBotForKey: () => bot,
    isWechatKey: () => false,
    botPermissions: { evaluate: () => ({ allowed: false }) },
    rememberSelfSentMessageId: () => {},
    cfg: {
      sendDelayMs: 0,
      semanticAux: { enabled: true, embeddingEnabled: true, historyEmbedTimeoutMs: 5000 },
    },
    social: { exitingSessions: new Set() },
    socialV2: { paused: false, conversations: new Map([[key, state]]) },
    api: {
      sessions: {
        async prompt({ content }: { content: { text: string }[] }) {
          const text = content[0]!.text;
          calls.push(text);
          if (text === 'first') throw new Error('synthetic failure');
          return { result: { ok: true, value: {} } };
        },
      },
    },
    isAgyBackend: false,
    pendingWakeKeys,
    pendingCarryoverReasons: new Map(),
    promptQueues,
    ensureSession: async () => 'test-session',
    getDshReady: () => true,
    getCurrentMode: () => 'reserved2',
    isSessionAllowedInCurrentMode: () => true,
    getSocialV2State: () => state,
    isCurrentSession: () => true,
    getState: () => ({ sessions: { [key]: 'test-session' } }),
    isOwnerQqSessionKey: () => false,
    canonicalV2Key: (k: string) => k,
    disarmPendingWakeLease: () => calls.push('disarmed'),
    buildWakeSnapshotV2: () => null,
    extractContextQueryV2: () => '记得上次说过的生日吗',
    withSlangContext: (text: string) => text,
    semanticAux: { embedText: async () => [] },
    sqliteMemory: { recallAsync: () => release.promise },
    buildWakePromptV2: () => {
      throw new Error('stale wake reached prompt building');
    },
  };
  // The fixture only implements ports used by these paths. Unexpected calls fail.
  const queue = mod.createSendChainAndPromptQueue(
    dependencies as unknown as Parameters<Loader['createSendChainAndPromptQueue']>[0],
  );
  for (const mode of ['state', 'turn']) {
    pendingWakeKeys.add(key);
    release = Promise.withResolvers<never[]>();
    const signal = Promise.withResolvers<void>();
    const work = release;
    dependencies.sqliteMemory.recallAsync = () => {
      signal.resolve();
      return work.promise;
    };
    const pending = queue.deliverPromptNow(key, '', { wakeReason: 'private' });
    await Promise.race([signal.promise, pending.then(() => assert.fail('recall did not start'))]);
    if (mode === 'state') state = makeState();
    else state.agentToken = 'other';
    work.resolve([]);
    assert.deepEqual(await pending, { ok: true, skipped: true });
    assert.equal(pendingWakeKeys.size, 0);
  }
  const first = queue.deliverPrompt(key, 'first', { silent: true });
  const next = queue.deliverPrompt(key, 'next', { silent: true });
  await assert.rejects(first, /synthetic failure/);
  assert.equal((await next).ok, true);
  assert.deepEqual(calls, ['disarmed', 'disarmed', 'first', 'next']);
  assert.equal(promptQueues.size, 0);
  const group = 'group:123456';
  const receipts: number[] = [];
  const onSentMessageId = (id: number | string) => receipts.push(Number(id));
  const a = queue.sendToQQ(group, '第一条', { forwardMode: 'force', onSentMessageId });
  const b = queue.sendToQQ(group, '第二条', {
    segments: [{ type: 'text', data: { text: '第二条' } }],
    onSentMessageId,
  });
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  const cancelled = queue.sendToQQ(key, '过期');
  bot._connectionEpoch++;
  assert.equal(await cancelled, false);
  assert.equal(queue.lastSendSucceeded(key), false);
  assert.equal(await queue.sendToQQ(key, '新消息', { onSentMessageId }), true);
  assert.equal(queue.lastSendSucceeded(key), true);
  assert.deepEqual(receipts, [1, 2, 3]);
  assert.equal(sent.length, 3);
  // Interrupt after the first physical send, not just before the queue starts.
  const multipart = '甲'.repeat(4100) + '末尾';
  const interrupted = await queue.sendToQQ(group, multipart, {
    forwardMode: 'never',
    onSentMessageId(id) {
      onSentMessageId(id);
      bot._connectionEpoch++;
    },
  });
  assert.equal(interrupted, false);
  assert.equal(sent.length, 4);
  assert.equal(queue.lastSendSucceeded(group), false);
  assert.equal(await queue.sendToQQ(group, multipart, { forwardMode: 'never', onSentMessageId }), true);
  assert.equal(queue.lastSendSucceeded(group), true);
  assert.deepEqual(receipts, [1, 2, 3, 4, 5, 6]);
  const skipped = await queue.deliverPrompt(key, 'skip', { silent: true, beforeDispatch: () => false });
  assert.deepEqual(skipped, { ok: true, skipped: true });
  assert.equal(calls.includes('skip'), false);
  return { keys: Object.keys(queue), calls, sent, receipts };
}
