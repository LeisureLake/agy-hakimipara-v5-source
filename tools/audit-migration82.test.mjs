// Disposable stores only. No host requests, installed profiles or external files.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createConsoleOpsHubRoutes } from '../.runtime-ts/src/routes/console-ops-hub.js';
import { createConfigSnapshotManager } from '../.runtime-ts/src/config-snapshots.js';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'migration82-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true, maxRetries: 4 }));
  const file = join(root, 'config.json');
  const cfg = { rev: 1, unknown: ['cat'] };
  fs.writeFileSync(file, JSON.stringify(cfg));
  const manager = createConfigSnapshotManager({ dataDir: root });
  const bundle = manager.exportMigrationBundle();
  bundle.config.rev = 2;
  const route = createConsoleOpsHubRoutes({ ROOT: root, cfg, configSnapshots: manager });
  const request = async (name, body) => {
    let response;
    assert.ok(await route({ method: 'POST', headers: {} }, {},
      new URL('http://localhost/api/ops/' + name), {
        readBody: async () => body,
        sendJson: (data, status = 200) => { response = { data, status }; },
      }));
    return response;
  };
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const assertClean = () => assert.deepEqual(fs.readdirSync(root).filter(n => n.startsWith('.hakimi-import-')), []);
  return { root, file, manager, request, bundle, cfg, read, assertClean };
}

test('console waits without blocking the thread, then snapshots only the winning revision', async t => {
  const { root, file, manager, request, bundle, read, cfg, assertClean } = fixture(t);
  const lock = new DatabaseSync(join(root, '.hakimi-import.lock'));
  lock.exec('BEGIN IMMEDIATE');
  let completed = false;
  const importing = request('migration/import', { bundle }).finally(() => { completed = true; });
  try {
    await delay(40);
    assert.equal(completed, false);
    assert.deepEqual(manager.listSnapshots(), []);
    fs.writeFileSync(file, '{"rev":7,"unknown":["new"]}');
  } finally {
    lock.close();
  }
  const result = await importing;
  assert.equal(result.status, 200, result.data.error);
  assert.equal(read().rev, 2);
  assert.equal(cfg.rev, 2);
  assert.equal(manager.listSnapshots().length, 1);
  const restored = await request('config-snapshots/restore', { id: result.data.backupId });
  assert.equal(restored.status, 200);
  assert.deepEqual(read(), { rev: 7, unknown: ['new'] });
  assert.deepEqual(cfg, read());
  assertClean();
});

test('retired cleanup waits outside the writer lock and cannot reach a newer journal', async t => {
  const { root, request, bundle, read, cfg, assertClean } = fixture(t);
  const retired = [];
  const original = fs.promises.rm;
  const release = Promise.withResolvers();
  t.mock.method(fs.promises, 'rm', async (dir, opts) => {
    if (basename(dir).startsWith('.hakimi-import-pending.done-')) {
      retired.push(dir);
      if (retired.length === 1) await release.promise;
    }
    return original(dir, opts);
  });
  let complete = false;
  const first = request('migration/import', { bundle }).finally(() => { complete = true; });
  try {
    for (let i = 0; i < 100 && !complete && !retired.length; i++) await delay(10);
    assert.equal(retired.length, 1);
    assert.equal(complete, false);
    assert.equal(read().rev, 2);
    assert.equal(cfg.rev, 2);
    const newer = { ...bundle, config: { rev: 3 } };
    const next = await request('migration/import', { bundle: newer });
    assert.equal(next.status, 200, next.data.error);
    assert.equal(retired.length, 2);
    assert.notEqual(retired[0], retired[1]);
    assert.ok(fs.existsSync(retired[0]));
    assert.equal(fs.existsSync(retired[1]), false);
  } finally {
    release.resolve();
  }
  assert.equal((await first).status, 200);
  assert.equal(cfg.rev, 3);
  assert.equal(read().rev, 3);
  assertClean();
});

test('failure during staging or after first publication leaves prior files and no active stages', async t => {
  const { root, request, bundle, read, cfg, assertClean } = fixture(t);
  const prior = read();
  bundle.roles = { 'new.md': 'first', 'other.md': 'second' };
  const rename = fs.renameSync;
  for (const failing of ['.hakimi-import-pending', 'other.md']) {
    const spy = t.mock.method(fs, 'renameSync', (from, to) => {
      if (basename(to) === failing) throw new Error('injected');
      return rename(from, to);
    });
    const result = await request('migration/import', { bundle });
    spy.mock.restore();
    assert.equal(result.status, 400);
    assert.match(result.data.error, /injected/);
    assert.deepEqual(read(), prior);
    assert.deepEqual(cfg, prior);
    assert.equal(fs.existsSync(join(root, 'roles', 'new.md')), false);
    assertClean();
  }
  assert.equal((await request('migration/import', { bundle })).status, 200);
  assert.equal(fs.readFileSync(join(root, 'roles', 'new.md'), 'utf8'), 'first');
  assertClean();
});
test('a contended multi-role import validates once and prepares one shared target directory', async t => {
  const { root, request, bundle, assertClean } = fixture(t);
  const lock = new DatabaseSync(join(root, '.hakimi-import.lock'));
  lock.exec('BEGIN IMMEDIATE');
  const roles = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + '.md', 'card ' + i]));
  let validations = 0;
  Object.defineProperty(bundle, 'roles', {
    value: { ...roles, toJSON() { validations++; return roles; } },
  });
  // A non-enumerable serializer observes validation without adding a role.
  Object.defineProperty(bundle.roles, 'toJSON', { enumerable: false });
  const mkdir = t.mock.method(fs, 'mkdirSync');
  const importing = request('migration/import', { bundle });
  try {
    await delay(65);
  } finally {
    lock.close();
  }
  const result = await importing;
  assert.equal(result.status, 200, result.data.error);
  assert.equal(validations, 1);
  assert.equal(mkdir.mock.calls.filter(call => call.arguments[0] === join(root, 'roles')).length, 1);
  assert.deepEqual(fs.readdirSync(join(root, 'roles')).sort(), Object.keys(roles).sort());
  assertClean();
});

test('a failed exclusive open never unlinks a swap file it did not create', async t => {
  const { manager } = fixture(t);
  const open = fs.openSync;
  let collision;
  t.mock.method(fs, 'openSync', (file, flags, ...args) => {
    if (!collision && flags === 'wx' && basename(file).startsWith('.hakimi-swap-')) {
      collision = file;
      fs.writeFileSync(file, 'another operation');
    }
    return open(file, flags, ...args);
  });
  assert.equal(manager.captureBeforeWrite(), null);
  assert.equal(fs.readFileSync(collision, 'utf8'), 'another operation');
});

test('busy timeout keeps the console responsive and leaves no snapshot, journal or pending writer', async t => {
  const { root, file, manager, request, bundle, cfg, assertClean } = fixture(t);
  const before = fs.readFileSync(file);
  const lock = new DatabaseSync(join(root, '.hakimi-import.lock'));
  lock.exec('BEGIN IMMEDIATE');
  let ticks = 0;
  const heartbeat = setInterval(() => ticks++, 50);
  try {
    const started = performance.now();
    const result = await request('migration/import', { bundle });
    assert.ok(performance.now() - started >= 4900);
    assert.equal(result.status, 400);
    assert.match(result.data.error, /正在迁移/);
    assert.ok(ticks > 10);
  } finally {
    clearInterval(heartbeat);
    lock.close();
  }
  await delay(150);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal(cfg.rev, 1);
  assert.deepEqual(manager.listSnapshots(), []);
  assertClean();
  assert.equal((await request('migration/import', { bundle })).status, 200);
  assert.equal(cfg.rev, 2);
  assertClean();
});
