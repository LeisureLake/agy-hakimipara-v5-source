import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createExtensionAdmin } from '../.runtime-ts/src/v5/extension-management.js';
import { createExtensionMarket, SOURCE_FILE } from '../.runtime-ts/src/extension-market.js';

const id = 'addon-local';
async function fixture(t) {
  const root = await fs.promises.mkdtemp(join(tmpdir(), 'ext84-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const events = [];
  const manager = {
    extensionsDir: root, list: () => [],
    pauseWatch: () => events.push('pause'), resumeWatch: () => events.push('resume'),
    purgeState: () => events.push('purge'), reload: async () => { events.push('reload'); return []; },
  };
  const create = () => createExtensionAdmin({ extDir: root, observations: {} },
    manager.reload, manager, () => ({})).createScaffold({ id });
  const remove = (options = { allowLocal: true }) => createExtensionMarket({ extensionManager: manager }).remove(id, options);
  return { root, dir: join(root, id), manager, events, create, remove };
}

test('independent scaffold instances publish exactly once with no blocking probes or rename', async t => {
  const { create, events, root } = await fixture(t);
  for (const key of ['existsSync', 'lstatSync', 'renameSync']) {
    t.mock.method(fs, key, () => assert.fail('blocking ' + key));
  }
  const results = await Promise.all([create(), create()]);
  assert.deepEqual(results.map(r => r.ok ? 200 : r.status).sort(), [200, 409]);
  assert.deepEqual(events, ['pause', 'resume', 'reload']);
  assert.deepEqual(await fs.promises.readdir(root), [id]);
});

test('scaffold publication reports a late conflicting directory and preserves its contents', async t => {
  const { dir, events, root, create } = await fixture(t);
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (from, to) => {
    if (to === dir) {
      await fs.promises.mkdir(dir);
      await fs.promises.writeFile(join(dir, 'external'), 'keep');
    }
    return rename(from, to);
  });
  assert.equal((await create()).status, 409);
  assert.deepEqual(await fs.promises.readdir(root), [id]);
  assert.equal(await fs.promises.readFile(join(dir, 'external'), 'utf8'), 'keep');
  assert.deepEqual(events, ['pause', 'resume']);
});

test('market removal reads its source without blocking and only purges after reload succeeds', async t => {
  const { root, dir, remove, events } = await fixture(t);
  await fs.promises.mkdir(dir);
  await fs.promises.writeFile(join(dir, SOURCE_FILE), JSON.stringify({ id, version: '1.0' }));
  for (const key of ['existsSync', 'lstatSync', 'readFileSync', 'renameSync']) {
    t.mock.method(fs, key, () => assert.fail('blocking ' + key));
  }
  const result = await remove({ purge: true });
  assert.equal(result.ok, true, result.error);
  assert.ok(events.indexOf('purge') > events.indexOf('reload'));
  assert.equal(events.filter(s => s === 'resume').length, 1);
  assert.deepEqual(await fs.promises.readdir(join(root, '.trash', basename(result.archive))), [SOURCE_FILE]);
});

test('failure on the second legacy file restores the first, releases watch and permits retry', async t => {
  const { root, dir, remove, events } = await fixture(t);
  for (const suffix of ['.mjs', '.js']) await fs.promises.writeFile(dir + suffix, suffix);
  const rename = fs.promises.rename;
  const fault = t.mock.method(fs.promises, 'rename', async (from, to) => {
    if (from === dir + '.js') throw new Error('second move failed');
    return rename(from, to);
  });
  const first = await remove({ allowLocal: true, purge: true });
  assert.equal(first.ok, false);
  assert.match(first.error, /second move failed/);
  assert.deepEqual(await fs.promises.readdir(join(root, '.trash')), []);
  for (const suffix of ['.mjs', '.js']) assert.equal(await fs.promises.readFile(dir + suffix, 'utf8'), suffix);
  assert.deepEqual(events, ['pause', 'resume']);
  fault.mock.restore();
  assert.equal((await remove()).ok, true);
  assert.equal((await fs.promises.readdir(join(root, '.trash'))).length, 2);
});

test('a failed reload restores archived files and leaves state untouched', async t => {
  const { root, dir, remove, manager, events } = await fixture(t);
  await fs.promises.writeFile(dir + '.mjs', 'initial');
  manager.reload = async () => {
    if (!events.includes('retry')) {
      events.push('retry');
      throw new Error('reload failure');
    }
    events.push('restored');
  };
  const result = await remove({ allowLocal: true, purge: true });
  assert.match(result.error, /reload failure/);
  assert.equal(await fs.promises.readFile(dir + '.mjs', 'utf8'), 'initial');
  assert.deepEqual(await fs.promises.readdir(join(root, '.trash')), []);
  assert.equal(events.includes('purge'), false);
  assert.ok(events.includes('restored'));
});

test('recovery never overwrites an external replacement and retains the archived copy', async t => {
  const { root, dir, remove, manager } = await fixture(t);
  await fs.promises.writeFile(dir + '.mjs', 'initial');
  manager.reload = async () => {
    await fs.promises.writeFile(dir + '.mjs', 'external');
    throw new Error('reload failure');
  };
  const result = await remove();
  assert.match(result.error, /回滚/);
  assert.equal(await fs.promises.readFile(dir + '.mjs', 'utf8'), 'external');
  const [archive] = await fs.promises.readdir(join(root, '.trash'));
  assert.equal(await fs.promises.readFile(join(root, '.trash', archive), 'utf8'), 'initial');
});

test('a blocked archive does not move a replacement that arrived during the retry delay', async t => {
  const { root, dir, remove, events } = await fixture(t);
  const file = dir + '.js';
  await fs.promises.writeFile(file, 'initial');
  const rename = fs.promises.rename;
  let injected = false;
  t.mock.method(fs.promises, 'rename', async (from, to) => {
    if (!injected && from === file) {
      injected = true;
      await fs.promises.writeFile(file, 'external replacement');
      throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    }
    return rename(from, to);
  });
  const result = await remove();
  assert.equal(result.ok, false);
  assert.equal(await fs.promises.readFile(file, 'utf8'), 'external replacement');
  assert.deepEqual(await fs.promises.readdir(join(root, '.trash')), []);
  assert.deepEqual(events, ['pause', 'resume']);
});

test('a scaffold cannot occupy the gap while a failed uninstall restores a directory', async t => {
  const { dir, manager, create, remove } = await fixture(t);
  await fs.promises.mkdir(dir);
  await fs.promises.writeFile(join(dir, 'original'), 'preserved');
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let reloads = 0;
  manager.reload = async () => {
    if (++reloads === 1) {
      started.resolve();
      await resume.promise;
      throw new Error('loader stopped');
    }
    return [];
  };
  const pending = remove();
  await started.promise;
  const other = create();
  try {
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(reloads, 1);
  } finally {
    resume.resolve();
  }
  assert.equal((await pending).ok, false);
  assert.equal((await other).status, 409);
  assert.equal(await fs.promises.readFile(join(dir, 'original'), 'utf8'), 'preserved');
});
