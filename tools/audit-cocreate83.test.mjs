import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSoulMarketRoutes } from '../.runtime-ts/src/routes/soul-market-routes.js';
import { createRoleAndPresetFileManager } from '../.runtime-ts/src/bridge/role-preset-files.js';
import { computeRoleContentSha256 } from '../.runtime-ts/src/role-cocreate-and-share.js';
import { readRoleSnapshot } from '../.runtime-ts/src/role-card.js';

function fixture(t) {
  const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'cocreate83-'));
  t.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
  const ctx = { ROOT, ROLE_SNAPSHOTS_DIR: path.join(ROOT, 'snapshots'),
    ...createRoleAndPresetFileManager({rootDir: ROOT, codeRoot: ROOT, stateDir: ROOT,
      atomicWriteText: fs.writeFileSync, sanitizeRoleName: String}) };
  fs.mkdirSync(ctx.ROLES_DIR);
  const file = ctx.roleFilePath('sample');
  fs.writeFileSync(file, 'before');
  const expectedSha256 = computeRoleContentSha256(ctx.readRoleContent('sample'));
  const handle = createSoulMarketRoutes(ctx);
  const save = async (extra = {}) => {
    let response;
    await handle({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/roles/co-create'), {
      readBody: async () => ({ roleName: 'sample', mode: 'revise', prompt: 'brief',
        saveNow: true, offlineTemplateOnly: true, expectedSha256, ...extra }),
      sendJson: (body, status = 200) => { response = { status, body }; },
    });
    return response;
  };
  return { ctx, file, save };
}

test('co-creation refuses an external revision even when the editor cache is warm', async t => {
  const { ctx, file, save } = fixture(t);
  fs.writeFileSync(file, 'edited');
  assert.equal((await save()).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), 'edited');
  const forced = await save({ forceOverwrite: true });
  assert.equal(forced.status, 200);
  const record = forced.body.snapshotSaved;
  assert.equal(record.saved, true);
  assert.equal(record.chars, 6);
  assert.equal(readRoleSnapshot(ctx.ROLE_SNAPSHOTS_DIR, 'sample', record.id).content, 'edited');
});

test('a second edit during snapshot publication wins even over a forced co-creation save', async t => {
  const { file, save } = fixture(t);
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (from, to) => {
    await rename(from, to);
    if (to.endsWith('.json')) fs.writeFileSync(file, 'concurrent revision');
  });
  const result = await save({ forceOverwrite: true });
  assert.equal(result.status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), 'concurrent revision');
});
