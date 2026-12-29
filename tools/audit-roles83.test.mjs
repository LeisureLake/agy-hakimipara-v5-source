import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRoleAndPresetFileManager } from '../.runtime-ts/src/bridge/role-preset-files.js';
import { listRoleSnapshots, readRoleSnapshot, saveRoleSnapshot } from '../.runtime-ts/src/role-card.js';
import {
  getRolesSnapshots, getRolesSnapshotContent, postRolesUpdate, postRolesRollback, postRolesDelete,
} from '../.runtime-ts/src/v5/role-management.js';

function fixture(t) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'role83-'));
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
  const ctx = createRoleAndPresetFileManager({
    rootDir, codeRoot: rootDir, stateDir: rootDir, atomicWriteText: fs.writeFileSync, sanitizeRoleName: String,
  });
  const dir = ctx.ROLE_SNAPSHOTS_DIR = path.join(rootDir, 'history');
  const name = 'sample';
  const file = ctx.roleFilePath(name);
  ctx.writeRoleContent(name, 'first');
  ctx.readRoleState = () => ({});
  const invoke = async (handler, body = {}) => {
    let result;
    const url = new URL('http://localhost/api/roles/update');
    url.searchParams.set('name', name);
    if (body.snapshotId) url.searchParams.set('id', body.snapshotId);
    await handler({
      ctx, url, req: { headers: {} }, log() {},
      readBody: async () => ({ name, ...body }),
      sendJson(payload, status = 200) { result = { status, payload }; },
    });
    return result;
  };
  return { invoke, name, dir, file };
}

test('console snapshot reads and writes avoid sync disk calls and round-trip the legacy shape', async t => {
  const { invoke, dir, name, file } = fixture(t);
  const { id } = saveRoleSnapshot(dir, name, 'ancient\n');
  const folder = path.join(dir, fs.readdirSync(dir)[0]);
  fs.writeFileSync(path.join(folder, 'broken.json'), '{');
  const observed = [];
  for (const method of ['readFileSync', 'writeFileSync', 'existsSync', 'mkdirSync', 'rmSync', 'readdirSync']) {
    const orig = fs[method];
    t.mock.method(fs, method, (target, ...args) => {
      if (String(target).startsWith(dir)) observed.push(method);
      return orig(target, ...args);
    });
  }
  assert.equal((await invoke(postRolesUpdate, { content: 'second' })).status, 200);
  const rows = (await invoke(getRolesSnapshots)).payload.snapshots;
  assert.equal(rows.length, 2);
  const fresh = rows.find(row => row.reason === 'before_update');
  assert.equal(fresh.preview, 'first');
  assert.equal((await invoke(getRolesSnapshotContent, { snapshotId: id })).payload.snapshot.content, 'ancient\n');
  assert.equal((await invoke(getRolesSnapshotContent, { snapshotId: '../broken' })).status, 404);
  assert.equal((await invoke(postRolesRollback, { snapshotId: id })).status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), 'ancient\n');
  assert.equal((await invoke(postRolesDelete)).status, 200);
  t.mock.restoreAll();
  assert.equal(readRoleSnapshot(dir, name, fresh.id).content, 'first\n');
  assert.ok(listRoleSnapshots(dir, name).some(item => item.reason === 'before_rollback'));
  assert.deepEqual(observed, []);
});

for (const handler of [postRolesUpdate, postRolesDelete, postRolesRollback]) {
  test(handler.name + ' keeps intervening external edits during snapshot I/O', async t => {
    const { invoke, dir, name, file } = fixture(t);
    const { id } = saveRoleSnapshot(dir, name, 'ancient\n');
    const mkdir = fs.promises.mkdir;
    t.mock.method(fs.promises, 'mkdir', async (...args) => {
      if (String(args[0]).startsWith(dir)) fs.writeFileSync(file, 'other\n');
      return mkdir(...args);
    });
    const result = await invoke(handler, { content: 'replace', snapshotId: id, forceOverwrite: true });
    assert.equal(result.status, 409);
    assert.equal(result.payload.code, 'ERR_ROLE_SHA256_MISMATCH');
    assert.equal(fs.readFileSync(file, 'utf8'), 'other\n');
  });
}

test('failed forced backup preserves current role and retry succeeds without temp artifacts', async t => {
  const { invoke, dir, name, file } = fixture(t);
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (...args) => {
    if (String(args[0]).startsWith(dir)) throw Object.assign(Error('busy'), { code: 'EBUSY' });
    return rename(...args);
  });
  const body = { content: 'second', expectedSha256: 'old', forceOverwrite: true };
  assert.equal((await invoke(postRolesUpdate, body)).status, 500);
  assert.equal(fs.readFileSync(file, 'utf8'), 'first\n');
  t.mock.restoreAll();
  assert.equal((await invoke(postRolesUpdate, body)).status, 200);
  const snapshots = listRoleSnapshots(dir, name);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].reason, 'before_force_overwrite');
  assert.deepEqual(fs.readdirSync(path.join(dir, fs.readdirSync(dir)[0])), [snapshots[0].id + '.json']);
});

test('two competing edits from a shared baseline do not duplicate backups or lose a revision', async t => {
  const { invoke, dir, name } = fixture(t);
  const results = await Promise.all(['second', 'third'].map(content => invoke(postRolesUpdate, { content })));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  assert.equal(listRoleSnapshots(dir, name).length, 1);
});

test('pinned v4.9.10 writer and reader exchange exact role bodies with console rollback after deletion', async t => {
  const script = new URL('../compat/src/role-card.js', import.meta.url);
  const bytes = fs.readFileSync(script);
  const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.equal(hash, '40aa03b1b33eaaf5ef8e8ec2397c49b04b88acde');
  const legacy = await import(script);
  const { dir, name, file, invoke } = fixture(t);
  for (let i = 0; i < 20; i++) {
    legacy.saveRoleSnapshot(dir, name, 'old ' + i, { nowMs: 1600000000000 + i });
  }
  const original = '---\ncustomField: keep\n---\n猫 🐾\n';
  fs.writeFileSync(file, original);
  assert.equal((await invoke(postRolesDelete)).status, 200);
  assert.ok(!fs.existsSync(file));
  const rows = legacy.listRoleSnapshots(dir, name);
  assert.equal(rows.length, 20);
  assert.equal(rows[0].reason, 'before_delete');
  assert.equal(rows.at(-1).preview, 'old 1');
  assert.equal(legacy.readRoleSnapshot(dir, name, rows[0].id).content, original);
  assert.deepEqual((await invoke(getRolesSnapshots)).payload.snapshots, rows);
  const result = await invoke(postRolesRollback, { snapshotId: rows[0].id });
  assert.equal(result.status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});
