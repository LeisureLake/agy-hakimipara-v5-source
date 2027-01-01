import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as routes from '../.runtime-ts/src/v5/role-management.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBootstrapFsAndLockManager } from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import { createConsoleOpsHubRoutes } from '../.runtime-ts/src/routes/console-ops-hub.js';
import { selectSnapshot } from '../.runtime-ts/src/v5/qq-wake.js';

test('role rename and delete survive state failure and retry', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'role-audit-'));
  let failures = 0;
  try {
    for (const op of ['Rename', 'Delete']) {
      const dir = path.join(root, op);
      fs.mkdirSync(dir);
      const roleFilePath = (n) => path.join(dir, n + '.md');
      fs.writeFileSync(roleFilePath('A'), 'test-role');
      let state = { role: 'A', mode: 'active', overrides: { 'qq:group:1': 'A' } },
        fail = true;
      const ctx = {
        validateRoleName: (n) => n,
        roleFilePath,
        ROLE_SNAPSHOTS_DIR: path.join(dir, 'snapshots'),
        readRoleContent: (n) => fs.readFileSync(roleFilePath(n), 'utf8'),
        readRoleState: () => state,
        writeRoleState(role, mode, overrides) {
          if (fail) throw Object.assign(Error('simulated ENOSPC'), { code: 'ENOSPC' });
          state = { role, mode, overrides };
        },
      };
      const replies = [];
      const run = () =>
        routes['postRoles' + op]({
          ctx,
          log: () => {},
          readBody: async () => ({ name: 'A', from: 'A', to: 'B' }),
          sendJson: (v, status = 200) => replies.push(status),
        });
      await assert.rejects(run(), { code: 'ENOSPC' });
      const first = {
        A: fs.existsSync(roleFilePath('A')),
        B: fs.existsSync(roleFilePath('B')),
        role: state.role,
      };
      fail = false;
      await run();
      assert.equal(first.role, 'A');
      assert.equal(first.B, false);
      assert.equal(state.overrides['qq:group:1'], op === 'Rename' ? 'B' : undefined);
      if (!first.A || replies.at(-1) !== 200 || state.role !== (op === 'Rename' ? 'B' : null)) failures++;
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.equal(failures, 0, 'Check state consistency and retry after injected write failure');
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-restart-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  const file = path.join(dir, 'current-role.json');
  const open = () =>
    createBootstrapFsAndLockManager({
      ROOT: dir,
      CODE_ROOT: dir,
      STATE_DIR: dir,
      ROLE_STATE_FILE: file,
      getRolesDir: () => dir,
      BRIDGE_LOG: path.join(dir, 'bridge.log'),
      ACTIVITY_LOG: path.join(dir, 'activity.log'),
      canonicalV2Key: (key) => key,
      redactSensitiveText: (value) => value,
    });
  return { dir, file, open };
}
for (const to of ['B', null])
  for (const moved of [false, true]) {
    test('restart resolves ' + (to ? 'rename' : 'delete') + ' moved=' + moved, async (t) => {
      const { dir, file, open } = fixture(t);
      const key = 'qq:group:1';
      const overrides = { 'wechat:group:1': 'C' };
      if (to) overrides[key] = to;
      open().writeRoleState(to, 'active', overrides, { from: 'A', to, active: true, keys: [key] });
      if (!moved || to) fs.writeFileSync(path.join(dir, (moved ? to : 'A') + '.md'), 'original');
      const manager = open();
      await manager.recoverRoleChange();
      await open().recoverRoleChange();
      const state = manager.readRoleState();
      assert.equal(state.role, moved ? to : 'A');
      assert.equal(state.overrides[key], moved ? (to ?? undefined) : 'A');
      assert.equal(state.overrides['wechat:group:1'], 'C');
      assert.ok(!('pendingRoleChange' in JSON.parse(fs.readFileSync(file, 'utf8'))));
    });
  }
test('ambiguous rename keeps both files and original recovery evidence', async (t) => {
  const { dir, file, open } = fixture(t);
  open().writeRoleState('B', 'active', {}, { from: 'A', to: 'B', active: true, keys: [] });
  for (const name of ['A', 'B']) fs.writeFileSync(path.join(dir, name + '.md'), name);
  const prior = fs.readFileSync(file);
  await assert.rejects(open().recoverRoleChange(), /冲突/);
  assert.deepEqual(fs.readFileSync(file), prior);
});
test('session classification agrees across live and stored turn sources', async () => {
  const handle = createConsoleOpsHubRoutes({
    isAgyBackend: true,
    api: { getLiveStatus: () => ({ sessions: [{ key: 'QQ:GROUP:1', active: true }] }) },
    state: { sessions: { 'WECHAT:GROUP:1': 's' } },
    v2TurnStartAt: new Map([['s', 1]]),
  });
  let turns;
  await handle(
    { method: 'GET', headers: {} },
    {},
    new URL('http://localhost/api/ops/active-turns-and-quotas'),
    {
      sendJson: (body) => {
        turns = body.activeTurns;
      },
    },
  );
  assert.deepEqual(
    turns.map((t) => t.kind),
    ['group', 'group'],
  );
});
test('only the matching delivered generation binds, never advances on selection', () => {
  for (const [sessionId, rotationCount, bind] of [
    ['s', 1, true],
    ['old', 1, false],
    ['s', 0, false],
  ]) {
    const cursor = { sessionId, rotationCount, convId: '', awaitingBind: true, lastDeliveredSeq: 7 };
    const snapshot = selectSnapshot(
      {
        cfg: {},
        getSocialV2State: () => ({ _promptDietCursor: cursor }),
        buildWakeSnapshotV2: () => ({}),
      },
      {
        key: 'qq:group:1',
        sessionId: 's',
        activeSessionStats: { conversationId: 'c', convTurns: 1, rotationCount: 1 },
      },
      { wakeReason: 'group' },
    );
    assert.equal(snapshot.dietEligible, bind);
    assert.equal(cursor.convId, bind ? 'c' : '');
    assert.equal(cursor.lastDeliveredSeq, 7);
  }
});
for (const op of ['Rename', 'Delete']) {
  test(op + ' rolls back an override-only change on file failure and can retry', async (t) => {
    const { dir, open } = fixture(t);
    const storage = open();
    const file = (name) => path.join(dir, name + '.md');
    fs.writeFileSync(file('A'), 'initial');
    const before = { role: 'C', mode: 'silent', overrides: { 'qq:group:1': 'A', 'wechat:group:1': 'C' } };
    storage.writeRoleState(before.role, before.mode, before.overrides);
    const ctx = {
      ...storage,
      roleFilePath: file,
      validateRoleName: (name) => name,
      ROLE_SNAPSHOTS_DIR: path.join(dir, 'backups'),
      readRoleContent: (name) => fs.readFileSync(file(name), 'utf8'),
    };
    const method = op === 'Rename' ? 'renameSync' : 'rmSync';
    const original = fs[method];
    const blocker = t.mock.method(fs, method, (target, ...args) => {
      if (target === file('A')) throw Object.assign(Error('injected'), { code: 'EPERM' });
      return original(target, ...args);
    });
    const replies = [];
    const run = () =>
      routes['postRoles' + op]({
        ctx,
        log() {},
        readBody: async () => ({ name: 'A', from: 'A', to: 'B' }),
        sendJson: (data, status = 200) => replies.push(status),
      });
    await assert.rejects(run(), { code: 'EPERM' });
    blocker.mock.restore();
    assert.deepEqual(open().readRoleState(), before);
    assert.equal(fs.readFileSync(file('A'), 'utf8'), 'initial');
    assert.deepEqual(replies, []);
    await run();
    assert.deepEqual(replies, [200]);
    const after = open().readRoleState();
    assert.equal(after.role, 'C');
    assert.equal(after.mode, 'silent');
    assert.equal(after.overrides['qq:group:1'], op === 'Rename' ? 'B' : undefined);
    assert.equal(after.overrides['wechat:group:1'], 'C');
  });
}
test('failed file commit and failed rollback preserve old live references until recovery', async t => {
  const {dir, file, open} = fixture(t);
  const manager = open();
  const roleFilePath = name => path.join(dir, name + '.md');
  fs.writeFileSync(roleFilePath('A'), 'original');
  manager.writeRoleState('A', 'active', {'qq:group:1':'A'});
  const original = fs.renameSync;
  let writes = 0;
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (from === roleFilePath('A') || (to === file && ++writes === 2)) {
      throw Object.assign(Error('injected'), {code:'ENOSPC'});
    }
    return original(from, to);
  });
  await assert.rejects(routes.postRolesRename({
    ctx: {...manager, roleFilePath, validateRoleName: String},
    readBody: async () => ({from:'A', to:'B'}), log(){}, sendJson:assert.fail
  }), AggregateError);
  fault.mock.restore();
  assert.equal(manager.readRoleState().role, 'A');
  assert.equal(manager.readRoleState().overrides['qq:group:1'], 'A');
  assert.throws(() => manager.writeRoleState('C', 'active'), /恢复/);
  await open().recoverRoleChange();
  assert.equal(open().readRoleState().role, 'A');
  assert.equal(fs.readFileSync(roleFilePath('A'),'utf8'),'original');
});
