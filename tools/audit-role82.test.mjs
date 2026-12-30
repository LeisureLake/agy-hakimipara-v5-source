import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRoleAndPresetFileManager } from '../.runtime-ts/src/bridge/role-preset-files.js';
import { postRolesUpdate } from '../.runtime-ts/src/v5/role-management.js';
import { computeRoleContentSha256 } from '../.runtime-ts/src/role-cocreate-and-share.js';
import { listRoleSnapshots, readRoleSnapshot } from '../.runtime-ts/src/role-card.js';

for (const forceOverwrite of [false, true]) {
  test('external same-size role edit survives cached admin update, force=' + forceOverwrite, async t => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'role82-'));
    t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));
    const ctx = createRoleAndPresetFileManager({
      rootDir, codeRoot: rootDir, stateDir: rootDir, atomicWriteText: fs.writeFileSync, sanitizeRoleName: String,
    });
    ctx.ROLE_SNAPSHOTS_DIR = path.join(rootDir, 'snapshots');
    const name = 'sample';
    fs.mkdirSync(ctx.ROLES_DIR);
    const file = ctx.roleFilePath(name);
    fs.writeFileSync(file, 'before\n');
    fs.utimesSync(file, 1700000000, 1700000000);
    const expectedSha256 = computeRoleContentSha256(ctx.readRoleContent(name));
    fs.writeFileSync(file, 'edited\n');
    fs.utimesSync(file, 1700000000, 1700000000);
    let response;
    await postRolesUpdate({
      req: { headers: {} }, url: { pathname: '/api/roles/update' }, ctx, log() {},
      readBody: async () => ({ name, content: 'replace', expectedSha256, forceOverwrite }),
      sendJson(body, status = 200) { response = { body, status }; },
    });
    assert.equal(response.status, forceOverwrite ? 200 : 409);
    assert.equal(fs.readFileSync(file, 'utf8'), forceOverwrite ? 'replace\n' : 'edited\n');
    assert.equal(ctx.readRoleContent(name), fs.readFileSync(file, 'utf8'));
    const snapshots = listRoleSnapshots(ctx.ROLE_SNAPSHOTS_DIR, name);
    assert.equal(snapshots.length, forceOverwrite ? 1 : 0);
    if (forceOverwrite) {
      assert.equal(snapshots[0].reason, 'before_force_overwrite');
      assert.equal(readRoleSnapshot(ctx.ROLE_SNAPSHOTS_DIR, name, snapshots[0].id).content, 'edited\n');
    } else assert.equal(response.body.currentSha256, computeRoleContentSha256('edited\n'));
  });
}
