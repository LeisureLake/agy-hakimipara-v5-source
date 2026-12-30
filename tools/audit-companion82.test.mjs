import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCompanionStateManager } from '../.runtime-ts/src/companion-state.js';

function setup(t) {
  const stateDir = fs.mkdtempSync(join(tmpdir(), 'companion82-'));
  const file = join(stateDir, 'companion-state.json');
  const options = { stateDir, now: () => 1723456789000 };
  t.after(() => fs.promises.rm(stateDir, { recursive: true, force: true, maxRetries: 3 }));
  return { options, file };
}

test('automatic mood changes coalesce while direct callers retain immediate persistence', async t => {
  const { file, options } = setup(t);
  const original = createCompanionStateManager(options);
  original.setMood({ valence: 4 });
  const payload = JSON.parse(fs.readFileSync(file));
  payload.legacyCounters = { streak: 12 };
  fs.writeFileSync(file, JSON.stringify(payload));
  const store = createCompanionStateManager({ ...options, bufferAutomaticWrites: true });
  const sync = t.mock.method(fs, 'writeFileSync');
  const rename = t.mock.method(fs.promises, 'rename');
  for (let i = 0; i < 40; i++) {
    store.recordRealActivity({ activity: 'event-' + i });
    store.nudgeMood({ dValence: 1 });
  }
  assert.equal(sync.mock.callCount(), 0);
  assert.equal(await store.flushPending(), true);
  assert.equal(rename.mock.callCount(), 1);
  const after = JSON.parse(fs.readFileSync(file));
  assert.equal(after.valence, 44);
  assert.equal(after.realActivity.activity, 'event-39');
  assert.deepEqual(after.legacyCounters, payload.legacyCounters);
  assert.deepEqual(createCompanionStateManager(options).getSnapshot(), store.getSnapshot());
  store.nudgeMood({ dValence: 8 });
  store.setMood({ valence: -10 });
  assert.equal(JSON.parse(fs.readFileSync(file)).valence, -10);
  await store.flushPending();
  assert.equal(JSON.parse(fs.readFileSync(file)).valence, -10);
});

test('shutdown publishes newest revision during a suspended write and removes stale temp', async t => {
  const { file, options } = setup(t);
  const output = createCompanionStateManager({ ...options, bufferAutomaticWrites: true });
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const write = fs.promises.writeFile;
  t.mock.method(fs.promises, 'writeFile', async (...args) => {
    await write(...args);
    started.resolve();
    await release.promise;
  });
  output.nudgeMood({ dValence: 3 });
  const pending = output.flushPending();
  await started.promise;
  output.recordRealActivity({ activity: 'latest' });
  try {
    assert.equal(output.flushPendingSync(), true);
    assert.equal(JSON.parse(fs.readFileSync(file)).realActivity.activity, 'latest');
  } finally { release.resolve(); }
  await pending;
  assert.equal(JSON.parse(fs.readFileSync(file)).realActivity.activity, 'latest');
  assert.deepEqual(fs.readdirSync(options.stateDir), ['companion-state.json']);
});

test('unreadable checkpoints survive reads, shutdown and mood changes', async t => {
  const { file, options } = setup(t);
  for (const raw of ['{', '[]', 'null']) {
    fs.writeFileSync(file, raw);
    const store = createCompanionStateManager({ ...options, bufferAutomaticWrites: true });
    store.nudgeMood({ dValence: 1 });
    store.setMood({ valence: 2 });
    assert.equal(await store.flushPending(), false);
    assert.equal(store.flushPendingSync(), false);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
});

test('transient publish error retains previous bytes and the latest revision can be retried', async t => {
  const { file, options } = setup(t);
  createCompanionStateManager(options).setMood({ valence: 8 });
  const previous = fs.readFileSync(file);
  const store = createCompanionStateManager({ ...options, bufferAutomaticWrites: true });
  const fail = t.mock.method(fs.promises, 'rename', async () => { throw new Error('fixture'); });
  store.nudgeMood({ dValence: 1 });
  assert.equal(await store.flushPending(), false);
  assert.deepEqual(fs.readFileSync(file), previous);
  fail.mock.restore();
  assert.equal(await store.flushPending(), true);
  assert.equal(JSON.parse(fs.readFileSync(file)).valence, 9);
});

import { createAsyncAtomicJsonWriter } from '../.runtime-ts/src/v5/atomic-json-writer.js';

test('neither publication mode unlinks or truncates a pre-existing stage', async t => {
  const { file, options } = setup(t);
  const writer = createAsyncAtomicJsonWriter(file);
  const write = fs.writeFileSync;
  const collide = (temp, data, opts) => {
    write(temp, 'other-writer', { flag: 'wx' });
    return write(temp, data, opts);
  };
  const sync = t.mock.method(fs, 'writeFileSync', collide);
  assert.equal(writer.flushSync({ value: 'sync' }), false);
  sync.mock.restore();
  const asyncWrite = t.mock.method(fs.promises, 'writeFile', async (...args) => collide(...args));
  writer.schedule({ value: 'async' });
  await writer.flushAsync();
  asyncWrite.mock.restore();
  assert.equal(writer.isPending(), true);
  assert.equal(fs.existsSync(file), false);
  const temps = fs.readdirSync(options.stateDir);
  assert.equal(temps.length, 2);
  for (const temp of temps) assert.equal(fs.readFileSync(join(options.stateDir, temp), 'utf8'), 'other-writer');
  assert.equal(writer.flushSync(), true);
});
