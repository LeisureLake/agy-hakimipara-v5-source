import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createConfigSnapshotManager as create, MIGRATION_BUNDLE_FORMAT as format } from '../.runtime-ts/src/config-snapshots.js';
import { commitMigration } from '../.runtime-ts/src/v5/migration-files.js';
import { recoverDowngrade } from './recover-downgrade74.mjs';

const configModule = new URL('../.runtime-ts/src/config-snapshots.js', import.meta.url).href;
const original = '{"rev":1}\r\n';
const broken = Buffer.from([0xef, 0xbb, 0xbf, 123, 34, 255, 0, 13, 10]);
const bundle = { format, config: { rev: 2 }, slang: ['new'] };
function temp(t, dir = tmpdir()) {
  const folder = fs.mkdtempSync(path.join(dir, 'audit-migration-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 }));
  return folder;
}
function fixture(t) {
  const dataDir = temp(t);
  const config = path.join(dataDir, 'config.json');
  fs.writeFileSync(config, original);
  const manager = create({ dataDir });
  const { id } = manager.captureBeforeWrite();
  return { dataDir, config, manager, id };
}

test('a damaged current file can be restored from a valid snapshot with the exact bytes preserved', t => {
  const { manager, id, config } = fixture(t);
  fs.writeFileSync(config, broken);
  const result = manager.restoreSnapshot(id);
  assert.deepEqual(JSON.parse(fs.readFileSync(config)), { rev: 1 });
  assert.deepEqual(fs.readFileSync(path.join(manager.snapDir, result.damagedConfigBackup)), broken);
  assert.deepEqual(manager.listSnapshots().map(s => s.id), [id]);
});

test('import of a damaged current file requires explicit recovery and does not guess credentials', t => {
  const { manager, dataDir, config } = fixture(t);
  fs.writeFileSync(config, '{"rev":');
  assert.throws(() => manager.importMigrationBundle(bundle), { code: 'DAMAGED_CONFIG' });
  assert.equal(fs.readFileSync(config, 'utf8'), '{"rev":');
  assert.equal(fs.existsSync(path.join(dataDir, 'slang.json')), false);
  const result = manager.importMigrationBundle(bundle, { recoverDamagedConfig: true });
  assert.equal(result.retainedFields, 0);
  assert.equal(fs.readFileSync(path.join(manager.snapDir, result.damagedConfigBackup), 'utf8'), '{"rev":');
  assert.deepEqual(JSON.parse(fs.readFileSync(config)), bundle.config);
});

test('a damaged backup that fails verification blocks restoration', t => {
  const { manager, id, config } = fixture(t);
  fs.writeFileSync(config, broken);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', function (file, ...args) {
    return String(file).endsWith('.bin') ? Buffer.from('short') : read(file, ...args);
  });
  assert.throws(() => manager.restoreSnapshot(id), /校验失败/);
  assert.deepEqual(read(config), broken);
});

test('unreadable current bytes are never treated as a damaged yet recoverable file', t => {
  const { manager, id, config } = fixture(t);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', function (file, ...args) {
    if (file === config) throw Object.assign(Error('fixture'), { code: 'EACCES' });
    return read(file, ...args);
  });
  assert.throws(() => manager.restoreSnapshot(id), { code: 'EACCES' });
  assert.equal(read(config, 'utf8'), original);
});

test('actual storage paths can be on different volumes, also works with forced EXDEV on a single-volume runner', t => {
  const dataDir = temp(t, fileURLToPath(new URL('../', import.meta.url)));
  const configPath = path.join(temp(t), 'alternate.json');
  const rename = fs.renameSync;
  let crossings = 0;
  t.mock.method(fs, 'renameSync', function (from, to) {
    if (to === configPath && path.dirname(from) !== path.dirname(configPath)) {
      crossings++;
      if (fs.statSync(dataDir).dev === fs.statSync(path.dirname(configPath)).dev)
        throw Object.assign(Error('simulated cross-device rename'), { code: 'EXDEV' });
    }
    return rename(from, to);
  });
  fs.writeFileSync(configPath, original);
  const manager = create({ dataDir, configPath });
  const { backupId } = manager.importMigrationBundle(bundle);
  assert.deepEqual(JSON.parse(fs.readFileSync(configPath)), bundle.config);
  manager.restoreSnapshot(backupId);
  assert.equal(crossings, 2);
  assert.deepEqual(JSON.parse(fs.readFileSync(configPath)), { rev: 1 });
  assert.deepEqual(fs.readdirSync(path.dirname(configPath)), ['alternate.json']);
  t.diagnostic(fs.statSync(dataDir).dev === fs.statSync(configPath).dev ? 'simulated EXDEV' : 'distinct physical volumes');
});

test('failure after an EXDEV swap restores an external file using a local atomic rename', t => {
  const root = temp(t);
  const external = path.join(temp(t), 'alt.json');
  fs.writeFileSync(external, original);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === external && path.dirname(from) !== path.dirname(to))
      throw Object.assign(Error('simulated cross-device rename'), { code: 'EXDEV' });
    if (String(from).endsWith('1.new')) throw Error('late fault');
    return rename(from, to);
  });
  assert.throws(() => commitMigration(root, external, [
    { target: 'config', text: '{"rev":2}' }, { target: 'slang', text: '[]' },
  ]), /late fault/);
  assert.equal(fs.readFileSync(external, 'utf8'), original);
  assert.deepEqual(fs.readdirSync(path.dirname(external)), ['alt.json']);
  assert.equal(fs.existsSync(path.join(root, '.hakimi-import-pending')), false);
});

for (const outside of [false, true]) {
  test('crash after swapping a custom configuration, external=' + outside, t => {
    const dataDir = temp(t);
    const configPath = path.join(outside ? temp(t) : dataDir, 'alt.json');
    fs.writeFileSync(configPath, original);
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', [
      'import fs from "node:fs"; import path from "node:path";',
      'import {createConfigSnapshotManager as create} from ' + JSON.stringify(configModule) + ';',
      'const [dataDir,configPath] = process.argv.slice(1), rename = fs.renameSync;',
      'fs.renameSync = (from,to) => {',
      ' if (to===configPath && path.dirname(from)!==path.dirname(to)) throw Object.assign(Error(),{code:"EXDEV"});',
      ' rename(from,to); if(to===configPath)process.exit(73); };',
      'create({dataDir}).importMigrationBundle(' + JSON.stringify(bundle) + ',{configPath});',
    ].join('\n'), dataDir, configPath], { windowsHide: true });
    assert.equal(child.status, 73, String(child.stderr));
    assert.deepEqual(JSON.parse(fs.readFileSync(configPath)), bundle.config);
    if (outside) {
      assert.throws(() => create({ dataDir }), /不匹配/);
      assert.deepEqual(JSON.parse(fs.readFileSync(configPath)), bundle.config);
      create({ dataDir, configPath });
    } else create({ dataDir });
    assert.equal(fs.readFileSync(configPath, 'utf8'), original);
    assert.equal(fs.existsSync(path.join(dataDir, 'slang.json')), false);
    assert.equal(fs.existsSync(path.join(dataDir, '.hakimi-import-pending')), false);
  });
}

test('post-downgrade recovery publishes a new copy and never resurrects metadata from a different conversation', t => {
  const archived = temp(t), active = temp(t);
  const output = path.join(temp(t), 'restored');
  const id = { sessionKey: 'synthetic', createdAt: 100, conversationId: 'same', workspaceId: 'sample' };
  const metadata = { privateCompactCount: 1, lastPrivateCompactAt: 2, privateCompactFailedAt: 3 };
  const file = root => path.join(root, 'state', 'agy-sessions.json');
  for (const root of [archived, active]) {
    fs.writeFileSync(path.join(root, 'config.json'), original);
    fs.mkdirSync(path.join(root, 'roles'));
    fs.writeFileSync(path.join(root, 'roles', 'ok.md'), root === archived ? 'old' : 'new');
    fs.mkdirSync(path.join(root, 'state'));
    const data = root === archived ? { ...id, ...metadata } : { ...id, privateCompactCount: 9 };
    const other = root === archived ? data : { ...id, conversationId: 'different' };
    fs.writeFileSync(file(root), JSON.stringify({ version: 1, sessions: { a: data, b: other } }));
  }
  const missing = ['a..b.md', '日本語カナ.md', 'big.md'];
  for (const name of missing) fs.writeFileSync(path.join(archived, 'roles', name), '汉'.repeat(180000));
  const before = fs.readFileSync(file(active));
  const report = recoverDowngrade(archived, active, output);
  assert.equal(report.restoredRoles, 3);
  assert.equal(report.roleConflicts, 1);
  assert.equal(report.restoredFields, 2);
  assert.equal(report.unmatchedSessions, 1);
  assert.deepEqual(fs.readFileSync(file(active)), before);
  assert.equal(fs.readFileSync(path.join(output, 'roles', 'ok.md'), 'utf8'), 'new');
  for (const name of missing)
    assert.deepEqual(fs.readFileSync(path.join(output, 'roles', name)), fs.readFileSync(path.join(archived, 'roles', name)));
  const { a, b } = JSON.parse(fs.readFileSync(file(output))).sessions;
  assert.deepEqual(a, { ...id, ...metadata, privateCompactCount: 9 });
  assert.deepEqual(b, { ...id, conversationId: 'different' });
  assert.throws(() => recoverDowngrade(archived, active, output), /目标已存在/);
});
