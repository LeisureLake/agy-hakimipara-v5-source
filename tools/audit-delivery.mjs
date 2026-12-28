// Run from the project root after npm run build:standalone. No live transports or accounts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { setImmediate as yieldTurn } from 'node:timers/promises';

const commit = '8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
const queueFile = 'src/bridge/qq-send-chain-and-prompt-queue.js';
const keys = ['private:123456', 'group:123456', 'wechat:private:123456', 'wechat:group:123456'];
const accepted = () => ({ result: { ok: true, value: {} } });

async function baseline(dir) {
  const git = (...args) => execFileSync('git', ['-C', '../agyhakimipara', ...args], { encoding: 'utf8' });
  assert.equal(git('rev-parse', 'v4.9.10^{commit}').trim(), commit);
  const archive = join(dir, 'tag.tar');
  git(
    'archive',
    '--format=tar',
    '--output=' + archive,
    commit,
    'src',
    'hooks',
    'public/views',
    'cat-workspace/.agents/plugins/qq-cat-runtime',
    'package.json',
  );
  execFileSync('tar', ['-xf', archive, '-C', dir]);
  const prefix = pathToFileURL(dir).href + '/';
  const shared = pathToFileURL(resolve('.runtime-ts/package.json')).href;
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.startsWith(prefix) && /^[@a-zA-Z]/.test(specifier) && !specifier.includes(':'))
        return next(specifier, { ...context, parentURL: shared });
      return next(specifier, context);
    },
  });
  try {
    return await import(pathToFileURL(join(dir, queueFile)).href);
  } finally {
    hook.deregister();
  }
}

function fixture(mod, prompt, overrides = {}) {
  const socialV2 = { paused: false, conversations: new Map() };
  const deps = {
    cfg: {},
    api: { sessions: { prompt } },
    queued: new Map(),
    QUEUE_MAX: 3,
    promptQueues: new Map(),
    pendingCarryoverReasons: new Map(),
    pendingWakeKeys: new Set(),
    getCurrentMode: () => 'reserved2',
    socialV2,
    social: { exitingSessions: new Set() },
    isSessionAllowedInCurrentMode: () => true,
    getDshReady: () => true,
    ensureSession: async (key) => key,
    isCurrentSession: (key, id) => key === id,
    withSlangContext: (text) => text,
    getSocialV2State: (key) => socialV2.conversations.get(key),
    canonicalV2Key: (key) => key,
    disarmPendingWakeLease: () => {},
    isOwnerQqSessionKey: () => false,
    getSelfUserId: () => 1234,
    promptAudit: { record: () => {} },
    log: () => {},
    ...overrides,
  };
  return { api: mod.createSendChainAndPromptQueue(deps), deps };
}

async function probe(mod, key, scenario, content, queued, withMedia) {
  const events = [];
  let current = true;
  const { api, deps } = fixture(
    mod,
    async (request) => {
      events.push(['submitted', request.sessionId, request.content, request.silent, request.mode]);
      if (scenario === 'lost-ack') throw Error('lost-ack');
      return accepted();
    },
    {
      getDshReady: () => !scenario.startsWith('offline'),
      isSessionAllowedInCurrentMode: () => scenario !== 'blocked',
      ensureSession: async (k) => {
        events.push(['session', k]);
        if (scenario === 'session-error') throw Error('session-error');
        if (scenario === 'session-reset') throw Error('会话创建期间已重置');
        current = scenario !== 'stale';
        return k;
      },
      isCurrentSession: () => current,
      resolveMediaList: async (media, { sessionKey }) => {
        events.push(['media', sessionKey]);
        return media;
      },
    },
  );
  const opts = {
    silent: true,
    noOfflineQueue: scenario !== 'offline-buffer',
    beforeDispatch: () => scenario !== 'cancelled',
    media: withMedia ? [{ type: 'image', text: 'offline-media' }] : [],
  };
  let result;
  try {
    result = await (queued ? api.deliverPrompt : api.deliverPromptNow)(key, content, opts);
  } catch (error) {
    result = { error: error.message };
  }
  assert.equal(deps.promptQueues.size, 0);
  // Do not accept "both versions threw the same unexpected fixture error".
  if (scenario === 'ok') assert.deepEqual(result, { ok: true, command: false });
  else if (scenario === 'offline-buffer') assert.deepEqual(result, { ok: true, queued: true });
  else if (scenario === 'offline-stop') assert.equal(result.reason, 'engine_not_ready');
  else if (scenario === 'session-reset') assert.equal(result.reason, 'session_reset');
  else if (scenario === 'cancelled') assert.equal(result.skipped, true);
  else if (scenario === 'stale') assert.match(result.error, /投递前会话已重置/);
  else if (scenario === 'blocked') assert.match(result.error, /当前模式不允许/);
  else assert.equal(result.error, scenario);
  assert.equal(
    events.filter(([label]) => label === 'submitted').length,
    Number(['lost-ack', 'ok'].includes(scenario)),
  );
  return { events, result, offline: [...deps.queued] };
}

async function differential(old, current) {
  let priority = 0,
    delivery = 0;
  const reasons = [
    'replyCheck',
    'timeout',
    'proactiveCheck',
    'ncmTrackChange',
    'ncm_track_change',
    'atMention',
    'nameMention',
    'question',
    'poke',
    'quote',
    'fact_check',
    'admin',
    'reminder',
    'direct',
    'keyword',
    '',
  ];
  const scenarios = [
    'ok',
    'blocked',
    'cancelled',
    'offline-buffer',
    'offline-stop',
    'session-error',
    'session-reset',
    'stale',
    'lost-ack',
  ];
  for (const key of keys) {
    for (const owner of [true, false])
      for (const reason of reasons)
        for (const suffix of ['', '@42', ':7', 'x']) {
          assert.equal(
            current.wakeSlotPriority(key, reason + suffix, owner),
            old.wakeSlotPriority(key, reason + suffix, owner),
          );
          priority++;
        }
    for (const scenario of scenarios)
      for (const text of ['short', '中文 🐈', 'left\nright', 'x'.repeat(9000)]) {
        for (const queued of [false, true])
          for (const withMedia of [false, true]) {
            const args = [key, scenario, text, queued, withMedia];
            assert.deepEqual(
              await probe(current, ...args),
              await probe(old, ...args),
              JSON.stringify([key, scenario, text.length, queued, withMedia]),
            );
            delivery++;
          }
      }
  }
  return { priority, delivery };
}

async function stress(current) {
  const sessions = 32,
    depth = 16,
    batches = 200;
  const calls = new Set(),
    active = new Set(),
    next = new Map();
  let peak = 0,
    failures = 0;
  const { api, deps } = fixture(current, async ({ sessionId, content }) => {
    const id = content[0].text;
    const [expected, serial] = id.split('|');
    assert.equal(sessionId, expected);
    assert(!calls.has(id), 'duplicate prompt');
    calls.add(id);
    assert.equal(Number(serial), next.get(expected) ?? 0, 'session order changed');
    next.set(expected, Number(serial) + 1);
    assert(!active.has(expected), 'overlapping session sends');
    active.add(expected);
    peak = Math.max(peak, active.size);
    try {
      await yieldTurn();
      if (Number(serial) % 11 === 0) await yieldTurn();
      if (Number(serial) % 101 === 17) throw Error('lost-ack:' + id);
      return accepted();
    } finally {
      active.delete(expected);
    }
  });
  for (let batch = 0; batch < batches; batch++) {
    const jobs = [];
    for (let offset = 0; offset < depth; offset++)
      for (let k = 0; k < sessions; k++) {
        const key = (k % 2 ? 'private:' : 'group:') + (100000 + Math.floor(k / 2));
        const serial = batch * depth + offset;
        const id = key + '|' + serial;
        const request = api.deliverPrompt(key, id, { silent: true });
        if (serial % 101 === 17) {
          failures++;
          jobs.push(assert.rejects(request, { message: 'lost-ack:' + id }));
        } else jobs.push(request.then((result) => assert.deepEqual(result, { ok: true, command: false })));
      }
    await Promise.all(jobs);
    assert.equal(active.size, 0);
    assert.equal(deps.promptQueues.size, 0);
  }
  assert.equal(peak, sessions);
  assert.equal(calls.size, sessions * depth * batches);
  return { providerAttempts: calls.size, success: calls.size - failures, injectedLostAcks: failures, peak };
}

async function mediaHandoff(current, cancelRecalledMessage) {
  let checked = 0;
  for (const key of keys)
    for (const action of ['unchanged', 'newer-message', 'recall', 'replace', 'rotate', 'pause', 'drain']) {
      const gate = Promise.withResolvers(),
        entered = Promise.withResolvers();
      const row = { messageId: 1, seq: 1, time: 1, text: 'hello', plain: 'hello' };
      const state = { agentToken: 'original', unread: [row], recentMessages: [row], lastUnreadSeq: 1 };
      const calls = [],
        seen = [];
      const { api, deps } = fixture(
        current,
        async (request) => {
          calls.push(request.sessionId);
          return accepted();
        },
        {
          resolveMediaList: async () => {
            entered.resolve();
            return gate.promise;
          },
          noteModelMessagesV2: (_, rows) => seen.push(...rows.map((r) => r.seq)),
          buildWakePromptV2: () => 'offline wake',
          buildWakeSnapshotV2: () => ({ partial: false, messages: [row], recent: [], readThroughSeq: 1 }),
        },
      );
      deps.socialV2.conversations.set(key, state);
      deps.pendingWakeKeys.add(key);
      const result = api.deliverPrompt(key, '', { wakeReason: 'private', media: [{ type: 'image' }] });
      await Promise.race([entered.promise, result.then(() => assert.fail('no media handoff'))]);
      switch (action) {
        case 'recall':
          cancelRecalledMessage(row);
          break;
        case 'rotate':
          state.agentToken = 'replacement';
          break;
        case 'replace':
          deps.socialV2.conversations.set(key, { ...state });
          break;
        case 'pause':
          deps.socialV2.paused = true;
          break;
        case 'drain':
          api.drainPromptQueue(key, 'reset');
          break;
        case 'newer-message':
          state.unread.push({ ...row, seq: 2, messageId: 2 });
          state.lastUnreadSeq = 2;
          break;
      }
      gate.resolve([]);
      const delivered = action === 'unchanged' || action === 'newer-message';
      if (action === 'drain') await assert.rejects(result, /reset/);
      else if (delivered) assert.deepEqual(await result, { ok: true, command: false });
      else assert.deepEqual(await result, { ok: true, skipped: true }, action);
      assert.deepEqual(calls, delivered ? [key] : [], action);
      assert.deepEqual(seen, delivered ? [1] : [], action);
      assert.equal(deps.promptQueues.size, 0);
      checked++;
    }
  return checked;
}

const scratch = resolve('.data');
mkdirSync(scratch, { recursive: true });
const dir = mkdtempSync(join(scratch, 'audit-delivery-'));
try {
  const home = join(dir, 'sandbox');
  mkdirSync(home);
  process.env.QQ_CAT_DATA_DIR = process.env.HOME = process.env.USERPROFILE = home;
  globalThis.fetch = async () => {
    throw Error('network disabled');
  };
  const current = await import('../.runtime-ts/src/bridge/qq-send-chain-and-prompt-queue.js');
  const { cancelRecalledMessage } = await import('../.runtime-ts/src/bridge/message-intake.js');
  const old = await baseline(dir);
  const delta = await differential(old, current);
  const stressRun = await stress(current);
  const media = await mediaHandoff(current, cancelRecalledMessage);
  console.log(JSON.stringify({ commit, delta, stress: stressRun, media }, null, 2));
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
