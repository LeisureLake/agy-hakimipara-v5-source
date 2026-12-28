import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createSendChainAndPromptQueue } from '../.runtime-ts/src/bridge/qq-send-chain-and-prompt-queue.js';
import { createSocialV1Engine } from '../.runtime-ts/src/bridge/social-v1-engine.js';

// Local scheduling only. No transports, network, or user data.
function fixture(prompt) {
  const promptQueues = new Map();
  const api = createSendChainAndPromptQueue({
    cfg: {},
    api: { sessions: { prompt } },
    promptQueues,
    pendingCarryoverReasons: new Map(),
    isSessionAllowedInCurrentMode: () => true,
    getDshReady: () => true,
    ensureSession: async (key) => key,
    isCurrentSession: (key, id) => key === id,
    withSlangContext: (text) => text,
    getSocialV2State: () => null,
  });
  return { api, promptQueues };
}

async function run(sessions, depth, batches) {
  const waits = [],
    elapsed = [],
    sequence = new Map(),
    active = new Set();
  let peak = 0;
  const { api, promptQueues } = fixture(async ({ sessionId, content }) => {
    assert(!active.has(sessionId), 'parallel delivery for one session');
    active.add(sessionId);
    peak = Math.max(peak, active.size);
    const [serial, start] = content[0].text.split(':').map(Number);
    assert.equal(serial, sequence.get(sessionId) ?? 0);
    sequence.set(sessionId, serial + 1);
    waits.push(performance.now() - start);
    await new Promise((resolve) => setImmediate(resolve));
    active.delete(sessionId);
    return { result: { ok: true, value: {} } };
  });
  for (let batch = 0; batch < batches; batch++) {
    const jobs = [],
      begin = performance.now();
    for (let i = 0; i < depth; i++) {
      for (let k = 0; k < sessions; k++) {
        jobs.push(
          api.deliverPrompt('qq:group:' + k, batch * depth + i + ':' + performance.now(), {
            silent: true,
          }),
        );
      }
    }
    elapsed.push(performance.now() - begin);
    const results = await Promise.all(jobs);
    assert(results.every((r) => r.ok && !r.skipped));
    assert.equal(promptQueues.size, 0);
  }
  assert.equal(waits.length, sessions * depth * batches);
  assert.equal(peak, sessions);
  function pct(samples, p) {
    samples.sort((a, b) => a - b);
    return +samples[Math.ceil(samples.length * p) - 1].toFixed(3);
  }
  return {
    sessions,
    depth,
    messages: waits.length,
    peak,
    enqueueBatchMedianMs: pct(elapsed, 0.5),
    waitP95Ms: pct(waits, 0.95),
    waitP99Ms: pct(waits, 0.99),
  };
}

async function checkCapacityRecovery() {
  let gate;
  const { api, promptQueues } = fixture(async () => {
    await gate.promise;
    throw new Error('synthetic provider failure');
  });
  for (let round = 0; round < 5; round++) {
    gate = Promise.withResolvers();
    const jobs = Array.from({ length: 512 }, (_, i) =>
      api.deliverPrompt(String(i % 16), 'load', { silent: true }),
    );
    const results = Promise.allSettled(jobs);
    await assert.rejects(api.deliverPrompt('extra', 'full'), { code: 'PROMPT_QUEUE_FULL' });
    if (round % 2 === 0) api.drainAllPromptQueues('reset');
    gate.resolve();
    for (const result of await results) {
      assert.equal(result.status, 'rejected');
      assert.equal(result.reason.message, round % 2 === 0 ? 'reset' : 'synthetic provider failure');
    }
    assert.equal(promptQueues.size, 0);
  }
}

async function checkResetHandoff(modeChange) {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const calls = [];
  const { api, promptQueues } = fixture(async ({ content }) => {
    const text = content[0].text;
    calls.push(text);
    if (text === 'old') {
      started.resolve();
      await release.promise;
    }
    return { result: { ok: true, value: {} } };
  });
  const send = (text) => api.deliverPrompt('group:1', text, { silent: true });
  const reason = modeChange ? /模式切换/ : /reset/;
  const first = assert.rejects(send('old'), reason);
  await started.promise;
  const queued = assert.rejects(send('discard'), reason);
  if (modeChange) {
    const engine = createSocialV1Engine({
      cfg: {},
      social: {
        states: new Map(),
        recentMessages: new Map(),
        pendingSummaries: new Map(),
        pendingTimers: new Map(),
        silentContext: new Map(),
        silentTurns: new Map(),
        exitingSessions: new Set(),
      },
      state: { sessions: {} },
      messageMediaStore: new Map(),
      promptQueues,
    });
    engine.cleanupSocialForModeChange();
  } else {
    api.drainPromptQueue('group:1', 'reset');
  }
  const next = [send('new'), send('last')];
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['old']);
  release.resolve();
  await Promise.all([first, queued]);
  assert((await Promise.all(next)).every((result) => result.ok && !result.skipped));
  assert.deepEqual(calls, ['old', 'new', 'last']);
  assert.equal(promptQueues.size, 0);
}

await run(32, 4, 5);
const runs = [await run(100, 5, 20), await run(512, 1, 40), await run(16, 32, 20)];
await checkCapacityRecovery();
await checkResetHandoff(false);
await checkResetHandoff(true);
console.log(
  JSON.stringify(
    {
      node: process.version,
      runs,
      recoveryRounds: 5,
    },
    null,
    2,
  ),
);
