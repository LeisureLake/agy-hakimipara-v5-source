import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRoleAndPresetFileManager } from '../.runtime-ts/src/bridge/role-preset-files.js';
import { listRoleSnapshots, readRoleSnapshot } from '../.runtime-ts/src/role-card.js';
import { getRolesContent, postRolesRename, postRolesDelete, postRolesUpdate } from '../.runtime-ts/src/v5/role-management.js';
import { postRolesImportCard } from '../.runtime-ts/src/v5/role-import-and-prompts.js';

function setup(t) {
  const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'roles84-'));
  t.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
  const ctx = createRoleAndPresetFileManager({
    rootDir: ROOT, codeRoot: ROOT, stateDir: ROOT, atomicWriteText: fs.writeFileSync, sanitizeRoleName: String,
  });
  const dir = ctx.ROLE_SNAPSHOTS_DIR = path.join(ROOT, 'history');
  const name = 'sample';
  const file = ctx.roleFilePath(name);
  ctx.readRoleState = () => ({});
  ctx.writeRoleContent(name, 'first');
  const invoke = async (handler, input = {}) => {
    let response;
    await handler({
      ctx, ROOT, STATE_DIR: ROOT, url: new URL('http://localhost/api/roles/update?name=sample'),
      req: { headers: {} }, log() {},
      readBody: async () => ({ name, ...input }),
      sendJson(data, status = 200) { response = { status, data }; },
    });
    return response;
  };
  const load = () => invoke(postRolesImportCard, { overwrite: true, data: { name, description: 'imported' } });
  return { ROOT, ctx, dir, name, file, invoke, load };
}

test('console content bypasses stale data with one async read, retaining legacy missing responses', async t => {
  const { ctx, name, file, invoke } = setup(t);
  fs.writeFileSync(file, 'other\n');
  const calls = [];
  for (const key of ['existsSync', 'readFileSync', 'statSync']) {
    const original = fs[key];
    t.mock.method(fs, key, (fp, ...args) => {
      if (fp === file) calls.push(key);
      return original(fp, ...args);
    });
  }
  assert.equal((await invoke(getRolesContent)).data.content, 'other\n');
  assert.deepEqual(calls, []);
  t.mock.restoreAll();
  assert.equal(ctx.readRoleContent(name), 'other\n');
  fs.unlinkSync(file);
  assert.equal((await invoke(getRolesContent)).status, 404);
  assert.equal((await invoke(postRolesUpdate, { content: 'new' })).status, 404);
});

test('legacy card import snapshots the exact disk revision without stale editor data', async t => {
  const { dir, file, name, load } = setup(t);
  fs.writeFileSync(file, 'other\n');
  assert.equal((await load()).status, 200);
  const [head] = listRoleSnapshots(dir, name);
  assert.equal(head.reason, 'before_import_card');
  assert.equal(readRoleSnapshot(dir, name, head.id).content, 'other\n');
  assert.match(fs.readFileSync(file, 'utf8'), /imported/);
});

test('an import cannot overwrite a newer edit made during the backup', async t => {
  const { file, dir, load } = setup(t);
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (src, dst) => {
    await rename(src, dst);
    if (src.startsWith(dir)) fs.writeFileSync(file, 'newer');
  });
  assert.equal((await load()).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), 'newer');
});

test('failed import snapshot keeps original role and permits a retry', async t => {
  const { dir, file, load } = setup(t);
  fs.writeFileSync(dir, 'busy');
  assert.equal((await load()).status, 500);
  assert.equal(fs.readFileSync(file, 'utf8'), 'first\n');
  fs.unlinkSync(dir);
  assert.equal((await load()).status, 200);
});

for (const handler of [postRolesRename, postRolesDelete]) {
  test(handler.name + ' invalidates the old role name before it can be reused', async t => {
    const { ctx, file, name, invoke } = setup(t);
    assert.equal((await invoke(handler, { from: name, to: 'second' })).status, 200);
    assert.throws(() => ctx.readRoleContent(name), { code: 'ENOENT' });
    fs.writeFileSync(file, 'reused');
    assert.equal(ctx.readRoleContent(name), 'reused');
  });
}
