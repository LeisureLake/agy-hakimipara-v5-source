import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWakeAndRoleHelpers } from '../.runtime-ts/src/bridge/social-v2-wake-and-role-helpers.js';
import * as legacy from '../.runtime-ts/src/v2-hybrid-speedup.js';
import * as guard from '../.runtime-ts/src/v5/reply-output-guard.js';
import * as policy from '../.runtime-ts/src/v5/turn-access-policy.js';
import * as envelope from '../.runtime-ts/src/v5/fast-envelope.js';
import * as lookup from '../.runtime-ts/src/v5/host-lookup.js';
import * as intents from '../.runtime-ts/src/v5/wake-intents.js';
import * as rollover from '../.runtime-ts/src/v5/turn-rollover.js';

test('the public speedup facade preserves the dedicated implementations', () => {
  const modules = { ...guard, ...policy, ...envelope, ...lookup, ...intents, ...rollover };
  assert.deepEqual(Object.keys(legacy).sort(), Object.keys(modules).sort());
  for (const [name, implementation] of Object.entries(modules)) assert.equal(legacy[name], implementation, name);
});

function roleFixture(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'role-io-'));
  const prior = Object.getOwnPropertyDescriptor(globalThis, '__qqCatFlushRoleInjectStore');
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, '__qqCatFlushRoleInjectStore', prior);
    else delete globalThis.__qqCatFlushRoleInjectStore;
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const card = name => path.join(folder, name + '.md');
  fs.writeFileSync(card('甲'), 'first');
  fs.writeFileSync(card('乙'), 'other');
  const state = { selections: 0, role: '甲', user: 'Alice' };
  const api = createWakeAndRoleHelpers({
    ROLES_DIR: folder,
    ROLE_STATE_FILE: path.join(folder, 'roles.json'),
    readRoleState: () => { state.selections++; return { role: state.role }; },
    sanitizeRoleName: name => name,
    getCfg: () => ({ role: { userName: state.user } }),
    getRoleInjectMaxChars: () => 1000,
    selectRoleText: (raw, mode, vars) => [raw, mode, vars.userName].join('/'),
  });
  return { api, card, state };
}

test('alternating 40 role hints costs two reads and one metadata check per hint, without caching macros', t => {
  const { api, state } = roleFixture(t);
  const reads = t.mock.method(fs, 'readFileSync');
  const stats = t.mock.method(fs, 'statSync');
  const probes = t.mock.method(fs, 'existsSync');
  for (let n = 0; n < 40; n++) {
    state.role = n % 2 ? '甲' : '乙';
    state.user = 'user' + n;
    assert.equal(api.roleHintForMode('v1'), [n % 2 ? 'first' : 'other', 'v1', state.user].join('/'));
  }
  assert.equal(state.selections, 40);
  assert.equal(reads.mock.callCount(), 2);
  assert.equal(stats.mock.callCount(), 40);
  assert.equal(probes.mock.callCount(), 0);
  api.resolveRoleAnchorText();
  assert.equal(state.selections, 41);
});

test('role cache observes atomic replacements, deletion, recreation, overrides and capacity', t => {
  const { api, card, state } = roleFixture(t);
  const reads = t.mock.method(fs, 'readFileSync');
  assert.equal(api.roleRawContent('甲'), 'first');
  const old = fs.statSync(card('甲'));
  fs.writeFileSync(card('new'), 'fresh');
  fs.utimesSync(card('new'), old.atime, old.mtime);
  fs.renameSync(card('new'), card('甲'));
  assert.equal(api.roleRawContent('甲'), 'fresh');
  fs.unlinkSync(card('甲'));
  assert.equal(api.roleRawContent('甲'), '');
  fs.writeFileSync(card('甲'), 'again');
  assert.equal(api.roleRawContent('甲'), 'again');
  assert.equal(api.roleRawContent(null), '');
  assert.equal(api.roleRawContent('../escape'), '');
  for (let n = 0; n < 8; n++) {
    fs.writeFileSync(card(String(n)), String(n));
    assert.equal(api.roleRawContent(String(n)), String(n));
  }
  assert.equal(api.roleRawContent('甲'), 'again');
  assert.equal(reads.mock.callCount(), 12);
  assert.equal(state.selections, 0);
});
