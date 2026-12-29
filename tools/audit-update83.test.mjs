import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { performOnlineUpdate, MINIMAL_CORE_VERIFY_FILES, SELF_UPDATE_LOCK_FILE } from '../.runtime-ts/src/self-updater.js';
import { rollbackTrackedFiles } from '../.runtime-ts/src/v5/update-io.js';

function setup(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'update83-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true, maxRetries: 4 }));
  const prod = join(root, 'installed');
  const staged = join(root, 'offline');
  function populate(dir, version) {
    for (const parts of MINIMAL_CORE_VERIFY_FILES) {
      fs.mkdirSync(join(dir, ...parts.slice(0, -1)), { recursive: true });
      fs.writeFileSync(join(dir, ...parts), version);
    }
    const sdk = join(dir, 'node_modules', '@modelcontextprotocol', 'sdk');
    fs.mkdirSync(sdk, { recursive: true });
    fs.writeFileSync(join(sdk, 'build'), version);
    fs.writeFileSync(join(dir, 'package.json'), JSON.stringify({ version, dependencies: { sdk: version } }));
    fs.mkdirSync(join(dir, 'roles'));
    fs.writeFileSync(join(dir, 'roles', 'custom.md'), version);
    fs.writeFileSync(join(dir, 'src', 'large.js'), Buffer.alloc(256 * 1024, version[0]));
    fs.writeFileSync(join(dir, 'src', 'same.js'), 'keep');
  }
  populate(prod, '2.0.0');
  populate(staged, '3.0.0');
  const run = opts => performOnlineUpdate({
    sourceTarballDir: staged, codeRoot: prod, targetPluginDir: prod, repo: 'local/fixture',
    fetchImpl: () => { throw Error('unexpected remote request'); }, ...opts,
  });
  return { root, prod, staged, run };
}

test('offline install publishes payload asynchronously while preserving roles and untouched files', async t => {
  const { prod, run } = setup(t);
  const same = join(prod, 'src', 'same.js');
  const before = fs.statSync(same, { bigint: true });
  const blocking = [];
  for (const key of ['readFileSync', 'writeFileSync', 'copyFileSync', 'renameSync']) {
    const original = fs[key];
    t.mock.method(fs, key, (...args) => {
      if (args.some(a => typeof a === 'string' && /large\.js|node_modules/.test(a))) blocking.push(key);
      return original(...args);
    });
  }
  assert.equal((await run()).ok, true);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(join(prod, 'roles', 'custom.md'), 'utf8'), '2.0.0');
  assert.equal(fs.statSync(same, { bigint: true }).mtimeNs, before.mtimeNs);
  assert.equal(fs.readFileSync(join(prod, 'src', 'large.js'))[0], '3'.charCodeAt(0));
  assert.deepEqual(blocking, []);
});

test('a second update in the same process cannot replace the first update lock', async t => {
  const { prod, run } = setup(t);
  const lock = join(prod, SELF_UPDATE_LOCK_FILE);
  const result = await run({ async _beforeFinalizeTestHook() {
    const owner = fs.readFileSync(lock, 'utf8');
    await assert.rejects(run(), /正在执行热更新|并发热更新/);
    assert.equal(fs.readFileSync(lock, 'utf8'), owner);
  } });
  assert.equal(result.ok, true);
  assert.equal(fs.existsSync(lock), false);
});

test('rollback renames fully copied backups and never falls back to an in-place copy after rename failure', async t => {
  const { root, prod } = setup(t);
  const rel = 'src/bridge.js';
  const dstPath = join(prod, rel);
  const bakPath = join(root, 'backup');
  fs.writeFileSync(bakPath, 'restored');
  const tracker = { createdFiles: [], createdDirs: [], overwritten: [{ rel, dstPath, bakPath }] };
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (src, dst) => {
    if (dst === dstPath) throw Object.assign(Error('publish failed'), { code: 'EIO' });
    return rename(src, dst);
  });
  const errors = await rollbackTrackedFiles(tracker, prod, root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /publish failed/);
  assert.equal(fs.readFileSync(dstPath, 'utf8'), '2.0.0');
  assert.equal(fs.readFileSync(bakPath, 'utf8'), 'restored');
  assert.deepEqual(fs.readdirSync(join(prod, 'src')).filter(name => name.includes('.rb-')), []);
  t.mock.restoreAll();
  assert.deepEqual(await rollbackTrackedFiles(tracker, prod, root), []);
  assert.equal(fs.readFileSync(dstPath, 'utf8'), 'restored');
});

test('rollback reports a missing backup without modifying the destination', async t => {
  const { root, prod } = setup(t);
  const dstPath = join(prod, 'src', 'bridge.js');
  const bakPath = join(root, 'missing');
  const tracker = { createdFiles: [], createdDirs: [], overwritten: [{ rel: basename(dstPath), dstPath, bakPath }] };
  assert.match((await rollbackTrackedFiles(tracker, prod, root))[0], /缺少回滚备份文件/);
  assert.equal(fs.readFileSync(dstPath, 'utf8'), '2.0.0');
});

test('a failed first dependency install rolls back to an absent node_modules', async t => {
  const { prod, run } = setup(t);
  const mods = join(prod, 'node_modules');
  fs.rmSync(mods, { recursive: true });
  await assert.rejects(run({ _beforeFinalizeTestHook() {
    assert.equal(fs.readFileSync(join(mods, '@modelcontextprotocol', 'sdk', 'build'), 'utf8'), '3.0.0');
    throw Error('reject install');
  } }), /reject install/);
  assert.equal(fs.existsSync(mods), false);
  assert.equal(fs.readFileSync(join(prod, 'src', 'bridge.js'), 'utf8'), '2.0.0');
  assert.equal(fs.existsSync(join(prod, SELF_UPDATE_LOCK_FILE)), false);
});

test('an edit during backup is retained, previous replacements revert and no temporary file leaks', async t => {
  const { prod, run } = setup(t);
  const target = join(prod, 'src', 'large.js');
  const copy = fs.promises.copyFile;
  t.mock.method(fs.promises, 'copyFile', async (from, to, flags) => {
    await copy(from, to, flags);
    if (from === target) await fs.promises.writeFile(target, 'external edit');
  });
  await assert.rejects(run(), /目标在更新期间已被修改/);
  assert.equal(fs.readFileSync(target, 'utf8'), 'external edit');
  assert.equal(fs.readFileSync(join(prod, 'src', 'bridge.js'), 'utf8'), '2.0.0');
  assert.deepEqual(fs.readdirSync(join(prod, 'src')).filter(name => name.endsWith('.tmp')), []);
  t.mock.restoreAll();
  assert.equal((await run()).ok, true);
});
