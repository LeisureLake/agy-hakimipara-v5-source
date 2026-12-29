import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { upgradePreflight, prepareUpgrade, verifyUpgrade, recoverUpgrade } from '../.runtime-ts/src/v5/upgrade-assistant.js';
import { createConsoleOpsHubRoutes } from '../.runtime-ts/src/routes/console-ops-hub.js';
import * as current from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import { registerHooks } from 'node:module';

// Only the assembled runtime carries the application's dependencies in a clean source checkout.
const legacyRoot = new URL('../compat/', import.meta.url).href;
const runtime = new URL('../.runtime-ts/package.json', import.meta.url).href;
const loader = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(legacyRoot) && /^[@a-z]/.test(specifier) && !specifier.includes(':'))
      return next(specifier, { ...context, parentURL: runtime });
    return next(specifier, context);
  },
});
const original = await import('../compat/src/bridge/bootstrap-fs-and-lock.js');
const { createTurnCollector: previousTurn } = await import('../compat/src/turn-collector.js');
loader.deregister();
import { createTurnCollector as currentTurn } from '../.runtime-ts/src/turn-collector.js';

const read = async (root, name) => JSON.parse(await fs.readFile(join(root, name), 'utf8'));
const write = async (root, name, data) => {
  const file = join(root, name);
  await fs.mkdir(join(file, '..'), { recursive: true });
  await fs.writeFile(file, typeof data === 'string' ? data : JSON.stringify(data));
};
async function fixture(t) {
  const parent = await fs.mkdtemp(join(tmpdir(), 'upgrade94-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(parent, 'data');
  await write(root, 'package.json', { name: 'agy-hakimipara', version: '4.9.10' });
  await write(root, 'config.json', { apiKey: 'SYNTHETIC_SECRET', unknown: { a: 5 }, socialV2: { context: { privateReadGroupMemory: true } } });
  await write(root, 'roles/Mika.md', '轻声短句');
  await write(root, 'state/current-role.json', { mode: 'active', role: 'Mika', overrides: { 'qq:group:1': 'Mika' } });
  await write(root, 'state/sessions.json', { sessions: { 'qq:group:1': 'test' }, sessionPolicies: {} });
  await write(root, 'state/owner-control.json', { policy: { enabled: true, version: 'old' }, memories: [] });
  await write(root, 'state/ui-prefs.json', { theme: 'dark' });
  await write(root, 'extensions/sample/index.mjs', 'throw Error("do not execute")');
  await write(root, 'state/plugin-sandbox-home/sample/notes.txt', 'opaque');
  await write(root, 'state/extensions-config.json', { scoped: { groups: ['1'], token: 'SYNTHETIC_SECRET' } });
  await write(root, 'assets/face.png', 'fixture');
  return { root, parent };
}

// Actual old/new session readers and turn collectors, using a deterministic offline response.
async function trial(root, api, collector) {
  const state = join(root, 'state');
  let sessions;
  const files = api.createBootstrapFsAndLockManager({
    ROOT: root, CODE_ROOT: root, STATE_DIR: state, ACTIVITY_LOG: join(state, 'activity.log'), BRIDGE_LOG: join(state, 'bridge.log'),
    STATE_FILE: join(state, 'sessions.json'), ROLE_STATE_FILE: join(state, 'current-role.json'),
    canonicalV2Key: key => key, getRolesDir: () => join(root, 'roles'),
    getState: () => sessions, setState: value => { sessions = value; }, redactSensitiveText: value => value,
  });
  files.loadState();
  assert.equal(sessions.sessions['qq:group:1'], 'test');
  assert.equal(files.resolveSessionRole('qq:group:1'), 'Mika');
  assert.equal(await fs.readFile(join(root, 'roles/Mika.md'), 'utf8'), '轻声短句');
  const db = new DatabaseSync(join(state, 'memory-v2.sqlite'), { readOnly: true });
  try {
    const fact = db.prepare('SELECT text FROM facts WHERE scope=?').get('qq:group:1').text;
    const turn = collector();
    turn.push({ type: 'turn/start', data: { turn: 1 } });
    turn.push({ type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: fact }] } } });
    assert.equal(turn.push({ type: 'turn/end', data: { turn: 1 } }).text, '明天画画');
  } finally { db.close(); }
}

test('WAL → isolated candidate → original 4.9.10 reader and collector → upgrade again', async t => {
  const { root, parent } = await fixture(t);
  const db = new DatabaseSync(join(root, 'state/memory-v2.sqlite'));
  let result;
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE facts(scope,text); INSERT INTO facts VALUES ('qq:group:1','明天画画'),('qq:group:2','PRIVATE_B')");
    result = await prepareUpgrade(root);
    assert.equal(db.prepare('SELECT count(*) AS n FROM facts').get().n, 2);
  } finally { db.close(); }
  const { receipt, candidate } = result;
  assert.equal((await verifyUpgrade(root, receipt)).verified, result.migrated);
  const target = join(parent, candidate);
  assert.equal((await read(target, 'state/ui-prefs.json')).theme, 'dark');
  assert.equal((await read(target, 'state/owner-control.json')).policy.enabled, false);
  assert.equal((await read(target, 'config.json')).socialV2.context.privateReadGroupMemory, false);
  assert.equal((await read(target, 'config.json')).apiKey, '');
  assert.equal((await read(target, 'config.json')).unknown.a, 5);
  assert.deepEqual((await read(target, 'state/extensions-config.json')).scoped, { groups: ['1'], token: '' });
  assert.equal(await fs.readFile(join(target, 'assets/face.png'), 'utf8'), 'fixture');
  await assert.rejects(fs.access(join(target, 'extensions/sample/index.mjs')));
  await trial(target, current, currentTurn);
  await trial(target, current, currentTurn);
  await write(target, 'state/new.txt', 'after cutover');
  await assert.rejects(verifyUpgrade(root, receipt));
  const recovery = await recoverUpgrade(root, receipt);
  const restored = join(parent, recovery.recovered);
  assert.equal((await read(restored, 'config.json')).apiKey, 'SYNTHETIC_SECRET');
  assert.equal(await fs.readFile(join(restored, 'state/plugin-sandbox-home/sample/notes.txt'), 'utf8'), 'opaque');
  assert.equal(await fs.readFile(join(target, 'state/new.txt'), 'utf8'), 'after cutover');
  await trial(restored, original, previousTurn);
  const retry = await prepareUpgrade(restored, root);
  assert.notEqual(retry.receipt, receipt);
  assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_SECRET|PRIVATE_B|Mika|画画/);
  console.log({ migrated: result.migrated, rollbackOnly: result.rollbackOnly, recovered: recovery.files, elapsedMs: recovery.elapsedMs, differences: recovery.differences });
});

test('preflight distinguishes missing, empty, unknown, unsupported, invalid, busy, permission and disk full', async t => {
  const { root, parent } = await fixture(t);
  const other = join(parent, 'other');
  assert.equal((await upgradePreflight(other)).reason, 'missing');
  await fs.mkdir(other);
  assert.equal((await upgradePreflight(other)).reason, 'empty');
  await write(other, 'config.json', {});
  assert.equal((await upgradePreflight(other)).reason, 'unknown');
  await write(other, 'package.json', { name: 'agy-hakimipara', version: '3.0' });
  assert.equal((await upgradePreflight(other)).reason, 'version');
  await write(other, 'config.json', '{');
  assert.equal((await upgradePreflight(other)).reason, 'invalid');
  await write(root, 'state/bridge.lock', 'busy');
  assert.equal((await upgradePreflight(root)).reason, 'locked');
  await assert.rejects(prepareUpgrade(root));
  await fs.unlink(join(root, 'state/bridge.lock'));
  const stat = t.mock.method(fs, 'statfs', async () => { throw Object.assign(Error(), { code: 'EACCES' }); });
  assert.equal((await upgradePreflight(root)).reason, 'permission');
  stat.mock.mockImplementation(async () => ({ bavail: 0, bsize: 1024 }));
  assert.equal((await upgradePreflight(root)).reason, 'space');
  await assert.rejects(prepareUpgrade(root));
  assert.deepEqual((await fs.readdir(parent)).sort(), ['data', 'other']);
});

test('tamper, partial copy, interrupted publication and concurrent mutation fail closed', async t => {
  const { root, parent } = await fixture(t);
  const fail = () => { throw Object.assign(Error('injected'), { code: 'ENOSPC' }); };
  for (const key of ['copyFile', 'writeFile', 'rename']) {
    const method = t.mock.method(fs, key, fail);
    await assert.rejects(prepareUpgrade(root));
    method.mock.restore();
    assert.deepEqual(await fs.readdir(parent), ['data']);
  }
  const copy = fs.copyFile.bind(fs);
  const mutate = t.mock.method(fs, 'copyFile', async (...args) => {
    await copy(...args);
    if (args[0] === join(root, 'roles/Mika.md')) await write(root, 'roles/Mika.md', 'changed');
  });
  await assert.rejects(prepareUpgrade(root));
  mutate.mock.restore();
  const { receipt } = await prepareUpgrade(root);
  await write(join(parent, receipt.split(':')[0], 'original'), 'config.json', {});
  await assert.rejects(recoverUpgrade(root, receipt));
  await assert.rejects(recoverUpgrade(root, '../' + receipt));
  assert.equal((await read(root, 'config.json')).unknown.a, 5);
});

test('admin-only preflight ignores client paths and returns no private paths or values', async t => {
  const { root } = await fixture(t);
  const route = createConsoleOpsHubRoutes({ ROOT: root });
  const request = async headers => {
    let result;
    await route({ method: 'POST', headers }, {}, new URL('http://localhost/api/ops/upgrade-check'), {
      readBody: () => { throw Error('unexpected body'); }, sendJson: (data, status) => { result = { data, status }; },
    });
    return result;
  };
  assert.equal((await request({ 'x-agent-token': 'no' })).status, 403);
  const { data } = await request({});
  assert.equal(data.ok, true);
  assert.match(data.archiveResult, /4\.9\.10 → 5/);
  assert.equal(data.archiveResult.includes(root), false);
  assert.doesNotMatch(data.archiveResult, /SYNTHETIC_SECRET|Mika/);
});

test('large independent archive, damaged SQLite and queued side effects', async t => {
  const { root, parent } = await fixture(t);
  await write(root, 'state/memory-v2.sqlite', 'not-a-db');
  await assert.rejects(prepareUpgrade(root));
  await fs.unlink(join(root, 'state/memory-v2.sqlite'));
  const db = new DatabaseSync(join(root, 'state/runtime.db'));
  db.exec("CREATE TABLE task_queue(status); INSERT INTO task_queue VALUES ('pending')");
  db.close();
  await assert.rejects(prepareUpgrade(root), { reason: 'locked' });
  await fs.unlink(join(root, 'state/runtime.db'));
  for (let index = 0; index < 64; index++) await write(root, 'roles/Card' + index + '.md', '文'.repeat(32000));
  const started = performance.now();
  const result = await prepareUpgrade(root);
  assert.equal((await verifyUpgrade(root, result.receipt)).verified, result.migrated);
  const recovery = await recoverUpgrade(root, result.receipt);
  assert.equal((await fs.readdir(join(parent, recovery.recovered, 'roles'))).length, 65);
  console.log({ largeCards: 64, elapsedMs: Math.round(performance.now() - started), recoveryMs: recovery.elapsedMs, differences: recovery.differences });
});
