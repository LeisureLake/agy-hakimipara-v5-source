import test from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { snapshot } from '../snapshot.js';
import * as config from '../core/config-snapshots.js';
type Paths = typeof import('../core/runtime-paths.js');
const load = (root: string, module: string) =>
  import(pathToFileURL(resolve(root, 'src', module + '.js')).href);
const makeDir = () => mkdtempSync(join(tmpdir(), 'v5-config-'));
const read = (dir: string, file = 'config.json') => JSON.parse(readFileSync(join(dir, file), 'utf8'));
test('4.9.10 config snapshots, role and slang bundles support upgrade, rollback and redacted export', async () => {
  const legacy: typeof config = await load('compat', 'config-snapshots');
  const dataDir = makeDir(),
    dir = join(makeDir(), 'v5');
  const fixture = {
    unknownV4: { nested: [null, 1, true] },
    agy: { model: 'test', binaryPath: 'old-path', externalApi: { openaiApiKey: 'mock-key' } },
  };
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify(fixture));
  writeFileSync(join(dataDir, 'slang.json'), '[{"word":"旧词"}]');
  writeFileSync(join(dataDir, 'lite.json'), '{"allow":{"groups":["55555"]}}');
  mkdirSync(join(dataDir, 'roles'));
  writeFileSync(join(dataDir, 'roles', '测试.md'), '角色');
  const old = legacy.createConfigSnapshotManager({ dataDir });
  const original = old.captureBeforeWrite()!;
  const fromOld = old.exportMigrationBundle();
  snapshot(dataDir, dir);
  const migrated = config.createConfigSnapshotManager({ dataDir: dir });
  const current = migrated.exportMigrationBundle();
  assert.deepEqual({ ...current, exportedAt: 0 }, { ...fromOld, exportedAt: 0 });
  assert.equal(JSON.stringify(current).includes('mock-key'), false);
  assert.deepEqual(read(dir, 'lite.json'), read(dataDir, 'lite.json'));
  assert.deepEqual(read(dir, 'slang.json'), read(dataDir, 'slang.json'));
  assert.equal(migrated.captureBeforeWrite()?.id, original.id);
  const alt = { ...fixture, unknownV4: { nested: ['revised'] } };
  writeFileSync(join(dir, 'config.json'), JSON.stringify(alt));
  const imported = migrated.importMigrationBundle(fromOld);
  assert.equal(imported.appliedSlang, true);
  assert.equal(imported.appliedRoles, 1);
  assert.deepEqual(read(dir), fixture);
  const downgraded = legacy.createConfigSnapshotManager({ dataDir: dir });
  downgraded.restoreSnapshot(imported.backupId);
  assert.deepEqual(read(dir), alt);
  migrated.restoreSnapshot(original.id);
  assert.deepEqual(read(dir), fixture);
  assert.deepEqual(read(dataDir), fixture);
});
test('initializing 4.9.10 user data in 5.0 retains edited presets, role cards and mode', async () => {
  const prev: Paths = await load('compat', 'runtime-paths'),
    next: Paths = await load('.runtime', 'runtime-paths');
  const dir = makeDir();
  prev.ensureRuntimeInitialized(dir);
  const custom = {
    'roles/双子星猫.md': '自定义',
    'cat-workspace/AGENTS.md': '自定义协议',
    'state/current-role.json': '{"role":"测试"}',
    'state/mode.json': '{"mode":"chat"}',
    'config.json': '{"consolePort":12345,"custom":true}',
  };
  for (const [name, text] of Object.entries(custom)) writeFileSync(join(dir, name), text);
  for (const api of [next, next, prev]) {
    api.ensureRuntimeInitialized(dir);
    for (const [name, text] of Object.entries(custom))
      assert.equal(readFileSync(join(dir, name), 'utf8'), text);
  }
});

test('QQ and WeChat aliases, overlapping IDs and owner interop preserve 4.9.10 decisions', async () => {
  type Api = typeof import('../core/identity-links.js');
  const [old, next]: [Api, Api] = await Promise.all([
    load('compat', 'identity-links'),
    load('.runtime', 'identity-links'),
  ]);
  const links = [
    null,
    { qqId: 'qq:private:9999', wx: 'Wx_User' },
    { qq: 8888, wx: 'wx_user' },
    { qq: 5555, wechat: 'other' },
    { qq: 7777, wxId: 'missing', enabled: false },
    { qq: 2222, wx: 'group' },
  ];
  const options = {
    getCfg: () => ({
      ownerQQ: 5555,
      adminQQs: [8888],
      wechat: { ownerWechatId: 'boss' },
      socialV2: { identityLinks: links },
    }),
    getWechatFriends: () => [{ alias: 'boss', user_id: 5555 }],
    getWechatIdMap: () => ({ 'p:Wx_User': { id: 8888 }, 'g:group': { is_group: true, id: 7777 } }),
    getWechatEntityIds: () => ({ friends: new Set(['5555']) }),
  };
  const exercise = (api: Api) => {
    const r = api.createIdentityResolver(options);
    return [
      api.normalizeIdentityLinks(links),
      r.getResolvedIdentityLinks(),
      r.getResolvedIdentityLinks({ includeUnresolved: true }),
      r.resolveLinkedPeer(9999),
      r.resolveLinkedPeer(8888, 'wechat'),
      r.isOwnerUser(8888),
      ...['private:5555', 'qq:private:5555', 'wechat:private:5555', 'group:5555'].map((k) => [
        r.isOwnerQqSessionKey(k),
        r.isOwnerWechatSessionKey(k),
      ]),
    ];
  };
  assert.deepEqual(exercise(next), exercise(old));
  assert.equal(
    next.createIdentityResolver(options).resolveLinkedPeer(9999)?.peerKey,
    'wechat:private:8888',
  );
});

test('offline directory round trip preserves old SQLite identities, new rows, reminders, custom config and binary files', async (t) => {
  const dir = makeDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, '4.9.10'),
    preview = join(dir, '5.0'),
    rollback = join(dir, 'rollback');
  const fixture = { unknownSetting: { keep: ['原始文本', false, 0] }, allow: { private: ['404'] } };
  for (const name of ['state', 'roles', 'assets', 'extensions', 'mods', 'audio', 'cat-workspace'])
    mkdirSync(join(origin, name), { recursive: true });
  writeFileSync(join(origin, 'config.json'), '\uFEFF' + JSON.stringify(fixture));
  const assets = [
    'roles/cat.md',
    'assets/icon.png',
    'audio/phrase.wav',
    'extensions/custom.mjs',
    'mods/sample.json',
    'cat-workspace/notes.md',
  ];
  for (const name of assets)
    writeFileSync(join(origin, name), Buffer.concat([Buffer.from(name), Buffer.from([0, 13, 10, 255])]));
  type Requests = typeof import('../core/join-requests.js');
  type Reminders = typeof import('../core/reminders.js');
  const old: Requests = await load('compat', 'join-requests');
  const current: Requests = await load('.runtime', 'join-requests');
  const oldReminders: Reminders = await load('compat', 'reminders');
  const newReminders: Reminders = await load('.runtime', 'reminders');
  function store(mod: Reminders, root: string) {
    return mod.createReminderStore({ filePath: join(root, 'state', 'reminders.json') });
  }
  function approval(mod: Requests, root: string, id: string) {
    const db = mod.createJoinRequestManager({ dbPath: join(root, 'state', 'requests.db') });
    try {
      return db.upsertRequestRecord({
        groupId: '123456',
        userId: id,
        flag: 'test-' + id,
        comment: 'fixture',
        qqLevel: 1,
      });
    } finally {
      db.close();
    }
  }
  const saved = store(oldReminders, origin).add({
    key: 'qq:private:404',
    time: '07:30',
    message: '晨间提醒',
  });
  assert.ok(saved.ok);
  const first = approval(old, origin, '404');
  const report = snapshot(origin, preview);
  assert.equal(report.databases, 1);
  const upgraded = approval(current, preview, '404');
  assert.equal(upgraded.isNew, false);
  assert.equal(upgraded.item.shortCode, first.item.shortCode);
  const second = approval(current, preview, '405');
  assert.equal(second.isNew, true);
  assert.equal(store(newReminders, preview).toggle(saved.reminder.id, false).ok, true);
  assert.equal(snapshot(preview, rollback).databases, 1);
  assert.equal(store(oldReminders, rollback).get(saved.reminder.id)?.enabled, false);
  assert.equal(store(oldReminders, origin).get(saved.reminder.id)?.enabled, true);
  assert.equal(approval(old, rollback, '405').item.shortCode, second.item.shortCode);
  assert.equal(approval(old, rollback, '404').item.shortCode, first.item.shortCode);
  for (const path of ['config.json', ...assets])
    assert.deepEqual(readFileSync(join(rollback, path)), readFileSync(join(origin, path)));
});
