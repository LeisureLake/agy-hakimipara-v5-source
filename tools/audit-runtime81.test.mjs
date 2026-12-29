import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCodexBinary } from '../.runtime-ts/src/codex-imagegen.js';
import { cleanupArchivedCatConversations } from '../.runtime-ts/src/client-ls-maintenance.js';

function scratch(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'runtime81-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
  return root;
}

test('desktop binary search ranks by mtime, ignores empty folders and refreshes on each lookup', t => {
  const root = scratch(t);
  const bin = join(root, 'OpenAI', 'Codex', 'bin');
  const options = { platform: 'win32', homedir: root, localAppData: root, appData: root, pathEnv: '', skipMsixProbe: true };
  const paths = [1, 2, 3].map(i => {
    const dir = join(bin, 'v' + i);
    fs.mkdirSync(dir, { recursive: true });
    const target = join(dir, 'codex.exe');
    if (i !== 3) {
      fs.writeFileSync(target, 'fixture');
      fs.utimesSync(target, i, i);
    }
    return target;
  });
  assert.equal(resolveCodexBinary('', options), paths[1]);
  fs.unlinkSync(paths[1]);
  assert.equal(resolveCodexBinary('', options), paths[0]);
});

test('maintenance ignores absent registries and fences active sessions before RPC', async t => {
  const stateDir = scratch(t);
  const file = join(stateDir, 'client-ls-registry.json');
  const calls = [];
  const opts = { stateDir, activeIds: ['A'], endpoint: { address: 'mock' },
    callClientLsRpc: async (...args) => { calls.push(args); return {}; } };
  assert.equal((await cleanupArchivedCatConversations(opts)).scanned, 0);
  fs.writeFileSync(file, '{');
  assert.equal((await cleanupArchivedCatConversations(opts)).ok, false);
  fs.writeFileSync(file, JSON.stringify({ conversationIds: ['A', 'A'] }));
  const summary = await cleanupArchivedCatConversations(opts);
  assert.equal(summary.skippedActive, 1);
  assert.deepEqual(calls, []);
});

import { createLorebookManager } from '../.runtime-ts/src/lorebook.js';
import { saveRoleSnapshot, listRoleSnapshots } from '../.runtime-ts/src/role-card.js';
import { createDirPollFallbackWatcher, snapshotExtensionDirEntries } from '../.runtime-ts/src/extensions/loader-helpers.js';
import { setTimeout as sleep } from 'node:timers/promises';

test('corrupt active-session registry fails closed before archive cleanup', async t => {
  const stateDir = scratch(t);
  fs.writeFileSync(join(stateDir, 'client-ls-registry.json'), JSON.stringify({ conversationIds: ['A'] }));
  fs.writeFileSync(join(stateDir, 'agy-sessions.json'), '{');
  let calls = 0;
  const result = await cleanupArchivedCatConversations({ stateDir, endpoint: { address: 'mock' },
    callClientLsRpc: async () => { calls++; return {}; } });
  assert.equal(result.ok, false);
  assert.match(result.error, /agy-sessions/);
  assert.equal(calls, 0);
});

test('world-book priority, equal-priority ties and exact UTF-16 budget match repeated eviction', t => {
  const store = createLorebookManager({ stateDir: scratch(t) });
  const input = Array.from({ length: 27 }, (_, i) => ({
    constant: true, content: '条目🐈' + i, order: i % 7, priority: (i * 11) % 5,
  }));
  assert.equal(store.saveEntriesForRole('global', input).added, input.length);
  const ordered = [...input].sort((a,b) => a.order - b.order);
  for (let maxChars = 0; maxChars <= 280; maxChars++) {
    const pool = ordered.slice();
    const render = () => pool.length ? '【角色世界书设定（按话题自动唤起）】\n' +
      pool.map(x => '- ' + x.content).join('\n') : '';
    while (maxChars && render().length > maxChars) {
      const priorities = pool.map(e => e.priority);
      pool.splice(priorities.lastIndexOf(Math.min(...priorities)), 1);
    }
    assert.equal(store.buildPromptInjection({ maxChars }), render(), String(maxChars));
  }
});

test('role snapshot retention with duplicates and out-of-order writes', t => {
  const root = scratch(t);
  const save = (body, nowMs) => saveRoleSnapshot(root, 'cat', body, { maxSnapshots: 2, nowMs });
  save('A', 1700000000001);
  save('B', 1700000000003);
  assert.equal(save('B', 1700000000004).skipped, 'duplicate');
  save('C', 1700000000002);
  assert.deepEqual(listRoleSnapshots(root, 'cat').map(x => x.savedAt), [1700000000003, 1700000000002]);
});

test('fallback watcher serializes delayed scans, tolerates read failure and stops on close', async t => {
  const root = scratch(t);
  const folder = join(root, 'plugin');
  fs.mkdirSync(folder);
  fs.writeFileSync(join(folder, 'index.mjs'), '');
  const previous = snapshotExtensionDirEntries(root);
  const events = [];
  let pending = 0, peak = 0, scans = 0;
  const read = fs.promises.readdir;
  t.mock.method(fs.promises, 'readdir', async (dir, ...args) => {
    if (dir !== root) return read(dir, ...args);
    peak = Math.max(peak, ++pending);
    try {
      await sleep(48);
      if (++scans === 1) throw new Error('interrupted');
      return await read(dir, ...args);
    } finally { pending--; }
  });
  const watcher = createDirPollFallbackWatcher(root, previous, (...event) => events.push(event), 20);
  t.after(() => watcher.close());
  async function until(check) {
    for (let i = 0; i < 300 && !check(); i++) await sleep(10);
    assert.ok(check());
  }
  await until(() => scans >= 3);
  assert.deepEqual(events, []);
  fs.writeFileSync(join(folder, 'helper.js'), 'ok');
  await until(() => events.length > 0);
  assert.deepEqual(events, [['change', 'plugin']]);
  await until(() => pending === 1);
  watcher.close();
  fs.writeFileSync(join(root, 'late.js'), '');
  await sleep(90);
  assert.equal(events.length, 1);
  assert.equal(peak, 1);
});

import { createRefImageStore } from '../.runtime-ts/src/ref-image-lib.js';

test('legacy and v2 image index return the same bytes on both APIs with no sync reads in the async path', async t => {
  // Legacy entries without timestamps default to the time of each read.
  t.mock.timers.enable({ apis: ['Date'], now: 1700000000000 });
  const store = createRefImageStore({ rootDir: scratch(t) });
  fs.mkdirSync(store.refDir, { recursive: true });
  const file = join(store.refDir, 'cat.png');
  fs.writeFileSync(file, Buffer.from('89504e470d0a1a0a', 'hex'));
  const items = [{ id: 'ref_cat', file: 'cat.png', mimeType: 'image/png', isSelf: true }];
  for (const data of [items, { version: 2, items }]) {
    fs.writeFileSync(store.indexFile, JSON.stringify(data));
    const sync = store.readFileBuffer('ref_cat');
    const spy = t.mock.method(fs, 'readFileSync', () => assert.fail('unexpected synchronous read'));
    try {
      const results = await Promise.all(Array.from({ length: 12 }, () =>
        store.readFileBuffer('ref_cat', { async: true })));
      for (const result of results) assert.deepEqual(result, sync);
      assert.equal(spy.mock.callCount(), 0);
    } finally { spy.mock.restore(); }
  }
  fs.truncateSync(file);
  await assert.rejects(store.readFileBuffer('ref_cat', { async: true }), /为空/);
});

import { serveStatic } from '../.runtime-ts/src/bridge/v5-console-response.js';
import { gunzipSync } from 'node:zlib';

test('HTTP asset cache retries missing files, shares a cold read, and keeps per-request encoding', async t => {
  const root = scratch(t);
  const folder = join(root, 'public', 'views');
  const file = join(folder, 'demo.js');
  const body = Buffer.from('demo'.repeat(1000));
  fs.mkdirSync(folder, { recursive: true });
  const read = fs.promises.readFile;
  let reads = 0;
  t.mock.method(fs.promises, 'readFile', async (name, ...args) => {
    if (name === file) reads++;
    return read(name, ...args);
  });
  async function send(gzip) {
    const response = {};
    const res = {
      writeHead(code, headers) { Object.assign(response, { code, headers }); },
      end(bytes) { response.bytes = bytes; },
    };
    assert.equal(await serveStatic({
      CODE_ROOT: root, SECURITY_HEADERS: {}, isSidecarReq: false, res,
      url: new URL('http://localhost/views/demo.js'),
      req: { method: 'GET', headers: { 'accept-encoding': gzip ? 'gzip' : 'identity' } },
    }), true);
    return response;
  }
  assert.equal((await send(true)).code, 404);
  fs.writeFileSync(file, body);
  const responses = await Promise.all(Array.from({ length: 32 }, (_, i) => send(i % 2 === 0)));
  assert.equal(reads, 1);
  for (const [index, { bytes, code, headers }] of responses.entries()) {
    assert.equal(code, 200);
    assert.equal(headers['content-encoding'], index % 2 === 0 ? 'gzip' : undefined);
    assert.deepEqual(index % 2 === 0 ? gunzipSync(bytes) : bytes, body);
  }
});

import { startSlowQueue } from '../.runtime-ts/src/bridge/v5-companion-jobs.js';

test('slow lane holds its lease during suspension, then recovers after one task fails', async t => {
  const jobs = ['sleep_consolidation', 'wiki_rebuild', 'wiki_rebuild'].map((taskType, id) => ({ id, taskType }));
  const done = [], failed = [];
  let release, attempts = 0;
  const waiting = new Promise(resolve => { release = resolve; });
  const ports = {
    runtimeDb: {
      recoverStaleRunningTasks: () => 0,
      claimNextTask: ({ lane }) => { assert.equal(lane, 'slow'); return jobs.shift(); },
      completeTask: (id, result) => done.push([id, result]),
      failTask: (id, reason) => failed.push([id, reason]),
    },
    log() {}, getCfg: () => ({}), getSemanticAux() {}, getFetchMediaData() {},
    sqliteMemory: { rebuildWikiPages() {
      if (++attempts === 1) throw new Error('injected');
      return 'rebuilt';
    } },
  };
  const { slowQueueTimer, drainSlowRuntimeQueue } = startSlowQueue(ports, { runSleepWithSemantic: () => waiting });
  t.after(() => clearInterval(slowQueueTimer));
  const active = drainSlowRuntimeQueue();
  assert.equal(await drainSlowRuntimeQueue(), 0);
  assert.equal(jobs.length, 2);
  release('slept');
  assert.equal(await active, 2);
  assert.deepEqual(done, [[0, 'slept'], [2, 'rebuilt']]);
  assert.deepEqual(failed, [[1, 'injected']]);
  assert.equal(await drainSlowRuntimeQueue(), 0);
});
