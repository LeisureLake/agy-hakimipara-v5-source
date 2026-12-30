import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as registry from '../.runtime-ts/src/client-ls/conversation-registry.js';

const { registerCatClientConversation: add, unregisterCatClientConversation: remove,
  updateClientConversationRegistration: update } = registry;

function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'registry85-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const file = join(dir, 'client-ls-registry.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const replace = ids => {
    const stage = file + '.external';
    fs.writeFileSync(stage, JSON.stringify({ conversationIds: ids, custom: { v: 5 } }));
    fs.renameSync(stage, file);
  };
  return { dir, file, read, replace };
}

test('external removals are not revived and directory caches stay independent', t => {
  const a = fixture(t), b = fixture(t);
  add(a.dir, 'first');
  add(b.dir, 'first');
  a.replace(['other']);
  add(a.dir, 'new');
  assert.deepEqual(a.read().conversationIds, ['other', 'new']);
  assert.deepEqual(a.read().custom, { v: 5 });
  a.replace(['replaced']);
  add(a.dir, 'new');
  assert.deepEqual(a.read().conversationIds, ['replaced', 'new']);
  assert.equal(remove(a.dir, 'new'), true);
  assert.deepEqual(a.read().custom, { v: 5 });
  assert.deepEqual(b.read().conversationIds, ['first']);
  assert.equal(remove(a.dir, 'new'), false);
});

test('registry writes never overwrite a damaged generation or leak failed additions into unrelated changes', t => {
  const { dir, file, read, replace } = fixture(t);
  for (const invalid of ['{', '{}', '{"conversationIds":"bad"}']) {
    fs.writeFileSync(file, invalid);
    add(dir, 'unsafe');
    assert.equal(fs.readFileSync(file, 'utf8'), invalid);
  }
  replace(['original']);
  add(dir, 'fresh');
  assert.deepEqual(read().conversationIds, ['original', 'fresh']);
});

test('sync hot registration and no-op removal do not parse the current generation again', t => {
  const { dir } = fixture(t);
  add(dir, 'hot');
  const reads = t.mock.method(fs, 'readFileSync');
  for (let i = 0; i < 12; i++) {
    add(dir, 'hot');
    assert.equal(remove(dir, 'missing'), false);
  }
  assert.equal(reads.mock.callCount(), 0);
});

test('concurrent turns share the directory queue, skip unchanged writes and keep the 500 most recent ids', async t => {
  const { dir, read, replace } = fixture(t);
  replace(Array.from({length: 500}, (_, i) => 'old' + i));
  const writes = t.mock.method(fs, 'renameSync');
  const syncReads = t.mock.method(fs, 'readFileSync');
  const syncWrites = t.mock.method(fs, 'writeFileSync');
  const parsed = t.mock.method(fs.promises, 'readFile');
  await Promise.all(Array.from({ length: 16 }, () => update(dir, 'same', true)));
  assert.equal(writes.mock.callCount(), 1);
  assert.equal(parsed.mock.callCount(), 1);
  await Promise.all([update(dir, 'A', true), update(dir, 'B', true), update(dir, 'A', false)]);
  assert.equal(syncReads.mock.callCount(), 0);
  assert.equal(syncWrites.mock.callCount(), 0);
  t.mock.restoreAll();
  const disk = read();
  assert.deepEqual(disk.custom, {v: 5});
  assert.equal(disk.conversationIds.includes('A'), false);
  assert.deepEqual(disk.conversationIds.slice(-2), ['same', 'B']);
  assert.ok(disk.conversationIds.length <= 500);
});

test('a stale staged edit is rebuilt after a concurrent registry replacement', async t => {
  const { dir, read, replace } = fixture(t);
  replace(['old']);
  const original = fs.promises.open;
  let changed = false;
  t.mock.method(fs.promises, 'open', async (...args) => {
    const handle = await original(...args);
    if (!changed) {
      changed = true;
      replace(['other']);
    }
    return handle;
  });
  await update(dir, 'new', true);
  assert.equal(changed, true);
  assert.deepEqual(read().conversationIds, ['other', 'new']);
  assert.deepEqual(fs.readdirSync(dir), ['client-ls-registry.json']);
});

test('busy rename yields, cancellation cannot publish a stale revision, and a retry works', async t => {
  const { dir, read, replace } = fixture(t);
  replace(['old']);
  const rename = fs.renameSync;
  let active = true, busy = true;
  t.mock.method(fs, 'renameSync', (...args) => {
    if (!busy) return rename(...args);
    busy = false;
    setTimeout(() => { active = false; }, 2);
    throw Object.assign(new Error('busy'), {code: 'EBUSY'});
  });
  await update(dir, 'cancelled', true, () => active);
  assert.equal(active, false);
  assert.deepEqual(read().conversationIds, ['old']);
  await update(dir, 'ok', true);
  assert.deepEqual(read().conversationIds, ['old', 'ok']);
  assert.deepEqual(fs.readdirSync(dir), ['client-ls-registry.json']);
});
