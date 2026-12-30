import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { readTranscriptEntries, readTranscriptState, resolveGeminiRootDirs }
  from '../.runtime-ts/src/client-ls/transcript-and-trajectory.js';
import { readCycle } from '../.runtime-ts/src/v5/client-turn-poll.js';

function fixture(t) {
  const home = fs.mkdtempSync(join(tmpdir(), 'poll82-'));
  t.after(() => fs.promises.rm(home, { recursive: true, force: true }));
  const root = join(home, '.gemini');
  function log(base = root, name = 'transcript.jsonl') {
    const dir = join(base, 'antigravity', 'brain', 'session', '.system_generated', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    return join(dir, name);
  }
  const read = (cancelled = () => false) => readTranscriptState('session', home, cancelled);
  return { home, root, log, read };
}

const line = (step, content) => JSON.stringify({ step_index: step, type: 'USER_INPUT', content }) + '\n';

test('polling discovers late profile, compact and full logs without sync file calls', async t => {
  const { home, root, log, read } = fixture(t);
  const profile = join(root, 'users', 'sample', '.gemini');
  const observed = [];
  for (const method of ['existsSync', 'readdirSync', 'statSync', 'openSync', 'readSync']) {
    const old = fs[method];
    t.mock.method(fs, method, (...args) => { observed.push(method); return old(...args); });
  }
  assert.equal(await read(), null);
  await fs.promises.writeFile(log(profile), line(1, 'profile'));
  assert.equal((await read()).entries[0].content, 'profile');
  const compact = log();
  await fs.promises.writeFile(compact, line(2, 'compact'));
  assert.equal((await read()).entries[0].content, 'compact');
  const full = log(root, 'transcript_full.jsonl');
  await fs.promises.writeFile(full, line(3, 'full'));
  assert.equal((await read()).entries[0].content, 'full');
  await fs.promises.unlink(full);
  assert.equal((await read()).entries[0].content, 'compact');
  assert.deepEqual(observed, []);
  t.mock.restoreAll();
  assert.deepEqual(resolveGeminiRootDirs(home), [root, profile]);
  assert.equal(readTranscriptEntries('session', home)[0].content, 'compact');
});

test('cancelled append does not mutate a shared UTF-8 tail or consume another turn', async t => {
  const { log, read } = fixture(t);
  const file = log();
  const split = Buffer.from(line(4, 'last 🐈'));
  const cut = split.indexOf(Buffer.from('🐈')) + 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from(line(1, 'start')), split.subarray(0, cut)]));
  const before = await read();
  const offset = before.byteOffset;
  fs.appendFileSync(file, split.subarray(cut));
  const stream = fs.createReadStream;
  let aborted = false;
  t.mock.method(fs, 'createReadStream', (...args) => {
    const tail = stream(...args);
    tail.once('open', () => { aborted = true; });
    return tail;
  });
  assert.equal(await read(() => aborted), null);
  assert.equal(before.byteOffset, offset);
  assert.equal(before.entries.length, 1);
  t.mock.restoreAll();
  const readers = await Promise.all(Array.from({ length: 12 }, () => read()));
  for (const state of readers) {
    assert.deepEqual(state.entries.map(x => x.content), ['start', 'last 🐈']);
    assert.equal(state.maxStep, 4);
  }
});

test('in-flight read cannot overwrite an intervening synchronous tail update', async t => {
  const { home, log, read } = fixture(t);
  const file = log();
  fs.writeFileSync(file, line(0, 'first'));
  await read();
  fs.appendFileSync(file, line(1, 'second'));
  const stream = fs.createReadStream;
  t.mock.method(fs, 'createReadStream', (...args) => {
    const tail = stream(...args);
    assert.equal(readTranscriptEntries('session', home).length, 2);
    return tail;
  });
  assert.deepEqual((await read()).entries.map(x => x.content), ['first', 'second']);
});

test('trajectory callbacks await disk reconciliation and recheck lifecycle before streaming', async () => {
  let active = true;
  const events = [];
  const turn = {
    lifecycle: { active: () => active }, session: {}, output: {}, metrics: {}, pendingToolBatch: [],
    consumeAvailableSteps: async () => { await Promise.resolve(); active = false; events.push('aborted'); },
    streamInFlightThinkingFromTrajectory: () => events.push('late'),
  };
  const cycle = await readCycle({ turn, shouldParallelProbeTraj: true,
    probe: { read: async () => ({ trajectory: { steps: [{}] } }) } });
  assert.equal(cycle, null);
  assert.deepEqual(events, ['aborted']);
});

test('continuous appends cannot starve the active poll or skip the next UTF-8 chunk', async t => {
  const { home, log } = fixture(t);
  const { readPollingTranscript } = await import('../.runtime-ts/src/client-ls/transcript-and-trajectory.js');
  const file = log();
  fs.writeFileSync(file, line(0, 'initial'));
  const open = fs.promises.open;
  let n = 0;
  t.mock.method(fs.promises, 'open', async (...args) => {
    const handle = await open(...args);
    fs.appendFileSync(file, line(++n, 'more 🐈'));
    return handle;
  });
  const poll = () => readPollingTranscript('session', home, () => false);
  assert.equal((await poll()).entries[0].content, 'initial');
  assert.equal((await poll()).entries[1].content, 'more 🐈');
  t.mock.restoreAll();
  assert.deepEqual((await poll()).entries.map(x => x.step_index), Array.from({ length: n + 1 }, (_, i) => i));
});

test('a missing watcher tree probes each directory at most once on attachment', async t => {
  const { home } = fixture(t);
  const { createTranscriptFileWatcher } = await import('../.runtime-ts/src/client-ls/transcript-and-trajectory.js');
  const probes = [];
  const exists = fs.existsSync;
  t.mock.method(fs, 'existsSync', path => { probes.push(path); return exists(path); });
  const watcher = createTranscriptFileWatcher('session', home);
  watcher.close();
  assert.deepEqual(probes, [...new Set(probes)]);
});

test('a hot reader only touches newly appended bytes after a large cold history', async t => {
  const { log, read } = fixture(t);
  const file = log();
  const old = Buffer.from(line(0, '历史'.repeat(80000)));
  fs.writeFileSync(file, old);
  assert.equal((await read()).byteOffset, old.length);
  const bytes = Buffer.from(line(1, '回复 🐈'));
  fs.appendFileSync(file, bytes);
  const ranges = [];
  const stream = fs.createReadStream;
  t.mock.method(fs, 'createReadStream', (path, options) => {
    const tail = stream(path, options);
    ranges.push({ path, ...options, tail });
    return tail;
  });
  const opens = t.mock.method(fs.promises, 'open');
  assert.equal((await read()).entries[1].content, '回复 🐈');
  assert.equal((await read()).entries.length, 2);
  assert.equal(opens.mock.callCount(), 0);
  assert.equal(ranges.length, 1);
  const [range] = ranges;
  assert.equal(range.path, file);
  assert.equal(range.start, old.length);
  assert.equal(range.end, old.length + bytes.length - 1);
  assert.equal(range.tail.bytesRead, bytes.length);
  assert.ok(range.tail.closed);
});
