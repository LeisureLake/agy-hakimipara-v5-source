import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import {
  createConfigSnapshotManager as manager,
  MIGRATION_BUNDLE_FORMAT as format,
} from '../core/config-snapshots.js';
import { createRoleAndPresetFileManager } from '../core/bridge/role-preset-files.js';
import { getRolesContent, postRole, postRolesUpdate } from '../core/v5/role-management.js';
import { listRoleSnapshots, roleFileStem as sanitizeRoleName, saveRoleSnapshot } from '../core/role-card.js';

function fixture(t: TestContext) {
  const root = fs.mkdtempSync(join(tmpdir(), 'review-data-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 }));
  return root;
}

async function legacy(root: string) {
  const module = join(root, 'original.mjs');
  // Git v4.9.10:src/config-snapshots.js, normalized to LF. No sibling checkout required.
  const source = fs.readFileSync('compat/src/config-snapshots.js', 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha256').update(source).digest('hex'),
    '21188e3e407dae38eab1483d26628f5314c8e20d195e2475725c9ed9e8bfa790');
  fs.writeFileSync(module, source);
  return (await import(pathToFileURL(module).href)).createConfigSnapshotManager as typeof manager;
}

test('original bundles retain exact role identity through selection, lookup and update', async t => {
  const root = fixture(t);
  const dest = join(root, 'target');
  fs.mkdirSync(join(root, 'roles'));
  const cards = [' spaced', 'spaced', 'a..b', 'ab', 'A B', 'x'.repeat(60), 'big'];
  for (const card of cards)
    fs.writeFileSync(join(root, 'roles', card + '.md'), card === 'big' ? 'z'.repeat(70_000) : card);
  const old = await legacy(root);
  const bundle = old({ dataDir: root }).exportMigrationBundle();
  const api = manager({ dataDir: dest });
  assert.equal(api.importMigrationBundle(bundle).appliedRoles, cards.length);
  const files = createRoleAndPresetFileManager({
    rootDir: dest, codeRoot: dest, stateDir: dest, atomicWriteText: fs.writeFileSync, sanitizeRoleName,
  });
  let active = '';
  const snapshots = join(dest, 'history');
  const ctx = {
    ...files,
    ROLE_SNAPSHOTS_DIR: snapshots,
    sanitizeRoleName,
    readRoleState: () => ({ role: active, mode: 'chat' }),
    writeRoleState: (name: string) => { active = name; },
  } as unknown as Parameters<typeof getRolesContent>[0]['ctx'];
  for (const name of cards) {
    const url = new URL('http://localhost/api/roles/update');
    url.searchParams.set('name', name);
    const results: unknown[] = [];
    const args = {
      ctx, url, log() {},
      readBody: async () => ({ accessToken: '', httpAccessToken: '', platform: '', scope: '', role: name, name, content: name === 'big' ? 'x'.repeat(1_100_000) : 'updated-' + name }),
      sendJson: (res: unknown) => { results.push(res); },
    };
    await postRole(args);
    assert.equal(active, name);
    await getRolesContent(args);
    const response = results[1] as { name: string; content: string };
    assert.equal(response.name, name);
    assert.equal(response.content, bundle.roles![name + '.md']);
    await postRolesUpdate({
      ...args,
      req: { headers: {} } as Parameters<typeof postRolesUpdate>[0]['req'],
      readBody: async options => {
        const payload = await args.readBody();
        assert.ok(options && options.maxBytes >= Buffer.byteLength(JSON.stringify(payload)));
        return payload;
      },
    });
    assert.equal((results[2] as {ok: boolean}).ok, true);
    assert.equal(files.readRoleContent(name).trimEnd(), (await args.readBody()).content);
  }
  assert.throws(() => files.validateRoleName('../ab'));
  assert.equal(sanitizeRoleName('../ab'), '');
  saveRoleSnapshot(snapshots, ' spaced', 'separate');
  assert.equal(listRoleSnapshots(snapshots, 'spaced').length, 1);
});

test('legacy packages above 32 MiB import without truncation and allow selected sections', async t => {
  const dataDir = fixture(t);
  const old = await legacy(dataDir);
  fs.mkdirSync(join(dataDir, 'roles'));
  for (let i = 0; i < 65; i++)
    fs.writeFileSync(join(dataDir, 'roles', i + '.md'), 'a'.repeat(512 * 1024));
  const bundle = old({ dataDir }).exportMigrationBundle();
  const target = join(dataDir, 'target');
  const api = manager({ dataDir: target });
  assert.equal(api.importMigrationBundle(bundle, { applyRoles: false }).appliedConfig, true);
  assert.equal(fs.existsSync(join(target, 'roles')), false);
  assert.equal(api.importMigrationBundle(bundle).appliedRoles, 65);
  assert.equal(fs.statSync(join(target, 'roles', '64.md')).size, 512 * 1024);
});

test('missing parent restores only local paths, and backup failure prevents partial commit', t => {
  const dataDir = fixture(t);
  const config = join(dataDir, 'config.json');
  const original = { agy: { binaryPath: 'demo-bin', old: true }, model: 'old' };
  fs.writeFileSync(config, JSON.stringify(original));
  const api = manager({ dataDir });
  const bundle = { format, config: { model: 'new' }, roles: { 'new.md': 'content' } };
  const state = join(dataDir, 'state');
  fs.writeFileSync(state, 'unavailable');
  assert.throws(() => api.importMigrationBundle(bundle), /快照保存失败/);
  assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')), original);
  assert.equal(fs.existsSync(join(dataDir, 'roles')), false);
  fs.unlinkSync(state);
  const result = api.importMigrationBundle(bundle);
  assert.equal(result.retainedFields, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')), { agy: { binaryPath: 'demo-bin' }, model: 'new' });
  assert.deepEqual(api.restoreSnapshot(result.backupId).config, original);
});

test('snapshot restore waits for the same SQLite migration lock as imports', async t => {
  const dataDir = fixture(t);
  const config = join(dataDir, 'config.json');
  fs.writeFileSync(config, '{"rev":1}');
  const id = manager({ dataDir }).captureBeforeWrite()!.id;
  fs.writeFileSync(config, '{"rev":2}');
  const db = new DatabaseSync(join(dataDir, '.hakimi-import.lock'));
  db.exec('BEGIN IMMEDIATE');
  const module = new URL('../core/config-snapshots.js', import.meta.url).href;
  const run = promisify(execFile)(process.execPath, ['--input-type=module', '-e',
    'import {createConfigSnapshotManager as manager} from ' + JSON.stringify(module) +
      ';manager({dataDir:process.argv[1]}).restoreSnapshot(process.argv[2])', dataDir, id],
    { windowsHide: true, timeout: 12000 });
  try {
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(fs.readFileSync(config, 'utf8'), '{"rev":2}');
  } finally {
    db.close();
  }
  await run;
  assert.equal(JSON.parse(fs.readFileSync(config, 'utf8')).rev, 1);
});
