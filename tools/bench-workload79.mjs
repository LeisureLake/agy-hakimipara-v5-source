// Synthetic local throughput probe for ordered session delivery and published JSON snapshots.
// Distinct from the update-copy and sticker-cache benchmarks. No transport or user profile.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { createMuxQueue } from '../.runtime-ts/src/mux-queue.js';
import { createAsyncAtomicJsonWriter } from '../.runtime-ts/src/v5/atomic-json-writer.js';

const sessions = 16;
const perSession = 1280;
const batch = 64;
const backlog = 512;
const idOf = (index) => 'lane-' + index;
const fileOf = (root, id) => join(root, id + '.json');
const message = (sessionId, seq) => ({ sessionId, seq, text: '消息 🐈 ' + seq + ' ' + 'x'.repeat(80) });
const ms = (value) => Number(value.toFixed(3));

function distribution(samples) {
  assert.ok(samples.length > 0);
  const ordered = samples.toSorted((a, b) => a - b);
  const pick = (quantile) => ms(ordered[Math.ceil(quantile * ordered.length) - 1]);
  return { count: ordered.length, p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: pick(1) };
}

function instrumentDisk(dir, delayMs) {
  const { writeFile, rename } = fs;
  const attempts = new Map();
  const faults = new Set();
  const stats = { writes: 0, bytes: 0, concurrentWrites: 0, busyInjected: 0 };
  let active = 0;
  fs.writeFile = async (file, data, ...options) => {
    assert.equal(dirname(file), dir);
    stats.writes++;
    stats.bytes += Buffer.byteLength(data);
    stats.concurrentWrites = Math.max(stats.concurrentWrites, ++active);
    try {
      if (delayMs) await delay(delayMs);
      return await writeFile(file, data, ...options);
    } finally {
      active--;
    }
  };
  fs.rename = async (file, target) => {
    assert.equal(dirname(target), dir);
    const count = (attempts.get(target) || 0) + 1;
    attempts.set(target, count);
    if (delayMs && count === 2) {
      stats.busyInjected++;
      faults.add(target);
      throw Object.assign(new Error('simulated transient contention'), { code: 'EBUSY' });
    }
    return rename(file, target);
  };
  return {
    stats,
    restore() {
      fs.writeFile = writeFile;
      fs.rename = rename;
    },
    verify() {
      assert.equal(active, 0);
      assert.equal(stats.writes, (sessions * perSession) / batch);
      assert.ok(stats.concurrentWrites > 1 && stats.concurrentWrites <= sessions);
      assert.equal(faults.size, delayMs ? sessions : 0);
      assert.equal(attempts.size, sessions);
      for (const count of attempts.values())
        assert.ok(count >= perSession / batch + Number(Boolean(delayMs)));
    },
  };
}

async function verifyDisk(dir) {
  const files = await fs.readdir(dir);
  assert.equal(files.length, sessions, 'leftover temp files or missing snapshots');
  for (let lane = 0; lane < sessions; lane++) {
    const sessionId = idOf(lane);
    const saved = JSON.parse(await fs.readFile(fileOf(dir, sessionId), 'utf8'));
    assert.equal(saved.sessionId, sessionId);
    assert.equal(saved.messages.length, perSession);
    for (let index = 0; index < perSession; index++) {
      assert.deepEqual(saved.messages[index], message(sessionId, index + 1));
    }
  }
}

async function run(dir, delayMs) {
  await fs.mkdir(dir);
  const errors = [];
  const lanes = new Map();
  const queueWait = [],
    commit = [],
    published = [];
  for (let lane = 0; lane < sessions; lane++) {
    const id = idOf(lane);
    const writer = createAsyncAtomicJsonWriter(fileOf(dir, id), { log: (detail) => errors.push(detail) });
    lanes.set(id, { messages: [], pendingSince: [], writer });
  }
  const queue = createMuxQueue(
    async ({ payload, arrived }) => {
      queueWait.push(performance.now() - arrived);
      const { sessionId, seq } = payload;
      const { messages, pendingSince, writer } = lanes.get(sessionId);
      assert.equal(seq, messages.length + 1, 'lane order changed');
      messages.push(payload);
      pendingSince.push(arrived);
      if (seq % batch) return;
      const start = performance.now();
      writer.schedule({ sessionId, messages });
      await writer.flushAsync();
      const completed = performance.now();
      assert.equal(writer.isPending(), false);
      commit.push(completed - start);
      for (const time of pendingSince) published.push(completed - time);
      pendingSince.length = 0;
    },
    { maxBacklog: backlog, onError: (key, error) => errors.push([key, String(error)]) },
  );

  const disk = instrumentDisk(dir, delayMs);
  // Node timer resolution is platform-dependent. Report percentiles without imposing host-specific SLAs.
  const loop = monitorEventLoopDelay({ resolution: 1 });
  let backpressure = 0;
  let elapsed;
  try {
    loop.enable();
    const start = performance.now();
    for (let seq = 1; seq <= perSession; seq++) {
      for (let lane = 0; lane < sessions; lane++) {
        const waiting = queue.waitForCapacity();
        if (waiting) {
          backpressure++;
          await waiting;
        }
        queue.enqueue({ payload: message(idOf(lane), seq), arrived: performance.now() });
      }
    }
    await queue.flushAll();
    elapsed = performance.now() - start;
  } finally {
    loop.disable();
    disk.restore();
  }
  assert.deepEqual(errors, []);
  assert.equal(queue.getActiveLaneCount(), 0);
  assert.equal(queueWait.length, sessions * perSession);
  assert.equal(published.length, queueWait.length);
  assert.equal(commit.length, queueWait.length / batch);
  assert.ok(backpressure > 0);
  assert.ok(loop.count > 0, 'event loop never sampled during concurrent writes');
  disk.verify();
  await verifyDisk(dir);
  return {
    delayMs,
    messages: published.length,
    elapsedMs: ms(elapsed),
    messagesPerSecond: Math.round((published.length * 1000) / elapsed),
    producerPauses: backpressure,
    ...disk.stats,
    queueWaitMs: distribution(queueWait),
    checkpointMs: distribution(commit),
    enqueueToPublishedMs: distribution(published),
    eventLoopDelayMs: {
      count: loop.count,
      p95: ms(loop.percentile(95) / 1e6),
      p99: ms(loop.percentile(99) / 1e6),
      max: ms(loop.max / 1e6),
    },
    verifiedMessages: published.length,
  };
}

const root = await fs.mkdtemp(join(tmpdir(), 'workload79-'));
try {
  const baseline = await run(join(root, 'local'), 0);
  const slow = await run(join(root, 'delayed'), 15);
  assert.equal(baseline.bytes, slow.bytes);
  console.log(JSON.stringify({ sessions, perSession, batch, backlog, baseline, slow }, null, 2));
} finally {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
}
