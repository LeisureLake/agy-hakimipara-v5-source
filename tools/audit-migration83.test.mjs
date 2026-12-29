import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createConfigSnapshotManager } from '../.runtime-ts/src/config-snapshots.js';
import { createConsoleOpsHubRoutes } from '../.runtime-ts/src/routes/console-ops-hub.js';

function setup(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'stage83-'));
  t.after(() => fs.promises.rm(root, { recursive: true, maxRetries: 3, force: true }));
  const config = join(root, 'config.json');
  const cfg = { rev: 1, extra: ['preserve'] };
  fs.writeFileSync(config, JSON.stringify(cfg));
  fs.mkdirSync(join(root, 'roles'));
  const prior = join(root, 'roles', 'a.md');
  fs.writeFileSync(prior, 'before');
  const manager = createConfigSnapshotManager({ dataDir: root });
  const bundle = manager.exportMigrationBundle();
  bundle.roles = { 'a.md': 'after', 'b.md': 'added' };
  bundle.config.rev = 2;
  const route = createConsoleOpsHubRoutes({ ROOT: root, cfg, configSnapshots: manager });
  const invoke = async (id = '') => {
    const api = id ? 'config-snapshots/restore' : 'migration/import';
    let response;
    await route({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/ops/' + api), {
      readBody: async () => id ? { id } : { bundle },
      sendJson: (data, status = 200) => { response = { data, status }; },
    });
    return response;
  };
  const clean = () => assert.deepEqual(fs.readdirSync(root).filter(n => n.startsWith('.hakimi-import-')), []);
  return { root, config, cfg, prior, invoke, clean };
}

function watchStaging(t, onSync) {
  const open = fs.promises.open;
  t.mock.method(fs.promises, 'open', async (path, flags, ...args) => {
    const handle = await open(path, flags, ...args);
    if (flags === 'wx' && path.includes('.hakimi-import-stage-')) {
      const sync = handle.sync.bind(handle);
      handle.sync = async () => { await onSync(basename(path)); await sync(); };
    }
    return handle;
  });
}

test('console import and restore fsync staged files asynchronously under one lock before publishing', async t => {
  const { root, cfg, prior, invoke, clean } = setup(t);
  const flushed = [];
  watchStaging(t, async name => {
    await new Promise(resolve => setImmediate(resolve));
    const other = new DatabaseSync(join(root, '.hakimi-import.lock'));
    try {
      assert.throws(() => other.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE'), { errcode: 5 });
    } finally { other.close(); }
    if (!flushed.length) {
      assert.equal(cfg.rev, 1);
      assert.equal(fs.readFileSync(prior, 'utf8'), 'before');
    }
    flushed.push(name);
  });
  const sent = await invoke();
  assert.equal(sent.status, 200, sent.data.error);
  assert.deepEqual(flushed.sort(), ['0.new', '0.old', '1.new', '2.new', '2.old', 'plan.json']);
  assert.equal(cfg.rev, 2);
  assert.equal(fs.readFileSync(prior, 'utf8'), 'after');
  const restored = await invoke(sent.data.backupId);
  assert.equal(restored.status, 200, restored.data.error);
  assert.deepEqual(flushed.slice(6).sort(), ['0.new', '0.old', 'plan.json']);
  assert.deepEqual(cfg, { rev: 1, extra: ['preserve'] });
  clean();
});

test('a failed stage flush leaves the live tree unchanged and releases the lock for a retry', async t => {
  const { cfg, prior, invoke, clean } = setup(t);
  watchStaging(t, name => { if (name === '1.new') throw Error('simulated volume failure'); });
  const sent = await invoke();
  assert.equal(sent.status, 400);
  assert.match(sent.data.error, /volume failure/);
  assert.equal(cfg.rev, 1);
  assert.equal(fs.readFileSync(prior, 'utf8'), 'before');
  clean();
  t.mock.restoreAll();
  assert.equal((await invoke()).status, 200);
  clean();
});

for (const target of ['config', 'prior']) {
  test('external edit during flush survives an abandoned migration: ' + target, async t => {
    const fixture = setup(t);
    const edited = target === 'config' ? '{"rev":9}' : 'edited';
    watchStaging(t, name => { if (name === 'plan.json') fs.writeFileSync(fixture[target], edited); });
    assert.equal((await fixture.invoke()).status, 400);
    assert.equal(fixture.cfg.rev, 1);
    assert.equal(fs.readFileSync(fixture[target], 'utf8'), edited);
    assert.equal(fs.existsSync(join(fixture.root, 'roles', 'b.md')), false);
    fixture.clean();
  });
}

test('local synchronous callers cannot stall their own pending console import', async t => {
  const { root, invoke } = setup(t);
  const local = createConfigSnapshotManager({ dataDir: root });
  let busy = false;
  watchStaging(t, name => {
    if (name !== 'plan.json') return;
    const start = performance.now();
    assert.throws(() => local.exportMigrationBundle(), /正在迁移/);
    assert.ok(performance.now() - start < 1000);
    busy = true;
  });
  const result = await invoke();
  assert.equal(result.status, 200, result.data?.error);
  assert.ok(busy);
  assert.equal(local.exportMigrationBundle().config.rev, 2);
});

test('plain cleanup-only migration context retains the immediate public API and releases its lock', t => {
  const { root, config } = setup(t);
  const manager = createConfigSnapshotManager({ dataDir: root });
  const bundle = manager.exportMigrationBundle();
  bundle.config.rev = 3;
  const response = manager.importMigrationBundle(bundle, {}, { cleanup: new Set() });
  assert.equal(response.appliedConfig, true);
  assert.equal(JSON.parse(fs.readFileSync(config, 'utf8')).rev, 3);
  assert.equal(manager.exportMigrationBundle().config.rev, 3);
});
