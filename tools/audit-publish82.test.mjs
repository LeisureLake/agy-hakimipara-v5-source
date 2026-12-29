import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createExtensionPublisher } from '../.runtime-ts/src/extension-publisher.js';
import { createExtensionAdmin } from '../.runtime-ts/src/v5/extension-management.js';

const id = 'sample-addon';
const script = "export default { id: 'sample-addon', name: 'Sample', version: '1.0.0' };\n";
const options = { persistChanges: true, autoFix: true };
async function fixture(t, legacy = false) {
  const root = await fs.promises.mkdtemp(join(tmpdir(), 'addon82-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = join(root, id);
  const events = [];
  const manager = {
    extensionsDir: root, list: () => [], pauseWatch: () => events.push('pause'),
    resumeWatch: () => events.push('resume'), reload: async () => events.push('reload'),
  };
  const create = () => createExtensionPublisher({ extensionManager: manager, probeGhTokenFn: null });
  const run = (patch, publisher = create()) => publisher.inspectForPublish(id, { ...options, patch });
  if (legacy) await fs.promises.writeFile(dir + '.mjs', script);
  else {
    await fs.promises.mkdir(join(dir, 'nested'), { recursive: true });
    await fs.promises.writeFile(join(dir, 'index.mjs'), script);
    await fs.promises.writeFile(join(dir, 'extension.json'), JSON.stringify({
      id, name: 'Sample', version: '1.0.0', author: 'Original', other: { keep: 17 },
    }));
    await fs.promises.writeFile(join(dir, 'nested', 'asset.txt'), 'unchanged');
    await fs.promises.writeFile(join(dir, '.env'), 'ignored');
  }
  return { root, dir, events, run, create, manager };
}
const manifestAt = async dir => JSON.parse(await fs.promises.readFile(join(dir, 'extension.json'), 'utf8'));

test('publisher stages only changed files and reads package content without sync disk calls', async t => {
  const { dir, events, run, create } = await fixture(t);
  const asset = join(dir, 'nested', 'asset.txt');
  const previous = await fs.promises.stat(asset, { bigint: true });
  for (const key of ['readFileSync', 'writeFileSync', 'readdirSync']) {
    t.mock.method(fs, key, () => assert.fail('blocking ' + key));
  }
  const r = await run({ author: 'New author' });
  assert.equal(r.diskChanged, true);
  assert.deepEqual(events, ['pause', 'resume', 'reload']);
  assert.equal((await fs.promises.stat(asset, { bigint: true })).mtimeNs, previous.mtimeNs);
  assert.equal(await fs.promises.readFile(join(dir, '.env'), 'utf8'), 'ignored');
  assert.equal(r.fileList.some(item => item.path === '.env'), false);
  assert.equal(r.fileList.some(item => item.path === 'nested/asset.txt'), true);
  assert.deepEqual((await manifestAt(dir)).other, { keep: 17 });
  assert.equal((await create().inspectForPublish(id)).sha256, r.sha256);
});

test('failed manifest switch restores earlier changes and a retry succeeds', async t => {
  const { dir, root, run, events } = await fixture(t);
  const rename = fs.promises.rename;
  let injected = false;
  t.mock.method(fs.promises, 'rename', async (src, dst) => {
    if (!injected && dst === join(dir, 'extension.json')) {
      injected = true;
      throw Object.assign(new Error('injected manifest failure'), { code: 'EIO' });
    }
    return rename(src, dst);
  });
  await assert.rejects(run({ version: '2.0.0' }), /injected manifest failure/);
  assert.deepEqual(events, ['pause', 'resume']);
  assert.deepEqual(await fs.promises.readdir(root), [id]);
  assert.deepEqual((await fs.promises.readdir(dir)).sort(), ['.env', 'extension.json', 'index.mjs', 'nested']);
  assert.equal((await manifestAt(dir)).version, '1.0.0');
  assert.equal(await fs.promises.readFile(join(dir, 'index.mjs'), 'utf8'), script);
  assert.equal((await run({ version: '2.0.0' })).diskChanged, true);
  assert.equal((await manifestAt(dir)).version, '2.0.0');
});

test('legacy conversion does not lose the single-file extension on failure', async t => {
  const { dir, root, run, events } = await fixture(t, true);
  const rename = fs.promises.rename;
  let failed = false;
  t.mock.method(fs.promises, 'rename', async (src, dst) => {
    if (!failed && dst === dir) {
      failed = true;
      throw new Error('injected directory failure');
    }
    return rename(src, dst);
  });
  await assert.rejects(run({ version: '1.2.0' }), /injected directory failure/);
  assert.deepEqual(await fs.promises.readdir(root), [id + '.mjs']);
  assert.equal(await fs.promises.readFile(dir + '.mjs', 'utf8'), script);
  assert.equal(events.includes('reload'), false);
  await run({ version: '1.2.0' });
  assert.deepEqual(await fs.promises.readdir(root), [id]);
  assert.equal((await manifestAt(dir)).version, '1.2.0');
});

test('independent publisher instances serialize read-modify-publish on the same directory', async t => {
  const { dir, events, run, create } = await fixture(t);
  await Promise.all([
    run({ author: 'New author' }),
    create().inspectForPublish(id, { ...options, rawInput: {}, patch: { description: 'new description' } }),
  ]);
  const result = await manifestAt(dir);
  assert.equal(result.author, 'New author');
  assert.equal(result.description, 'new description');
  assert.deepEqual(events, ['pause', 'resume', 'reload', 'pause', 'resume', 'reload']);
});

test('scaffold write failure cleans private staging and leaves a retryable target', async t => {
  const { root, manager, events } = await fixture(t, true);
  const admin = createExtensionAdmin({ extDir: root, observations: {} }, manager.reload, manager, () => ({}));
  const write = fs.promises.writeFile;
  let failed = false;
  t.mock.method(fs.promises, 'writeFile', async (file, ...args) => {
    if (!failed && basename(file) === 'LICENSE') {
      failed = true;
      throw new Error('injected scaffold failure');
    }
    return write(file, ...args);
  });
  await assert.rejects(admin.createScaffold({ id: 'new-addon' }), /injected scaffold/);
  assert.deepEqual(await fs.promises.readdir(root), [id + '.mjs']);
  assert.equal((await admin.createScaffold({ id })).status, 409);
  assert.deepEqual(events, []);
  assert.equal((await admin.createScaffold({ id: 'new-addon' })).ok, true);
  assert.deepEqual(events, ['pause', 'resume', 'reload']);
});

test('external changes during staging survive a failed publication', async t => {
  const { dir, root, run } = await fixture(t);
  const write = fs.promises.writeFile;
  const manifest = join(dir, 'extension.json');
  t.mock.method(fs.promises, 'writeFile', async (file, ...args) => {
    await write(file, ...args);
    if (basename(file) === 'extension.json') await write(manifest, '{"edited":true}');
  });
  await assert.rejects(run({ version: '1.1.0' }), /已变更/);
  assert.deepEqual(await manifestAt(dir), { edited: true });
  assert.deepEqual(await fs.promises.readdir(root), [id]);
  assert.equal(await fs.promises.readFile(join(dir, 'index.mjs'), 'utf8'), script);
});

test('a failed removal after legacy promotion rolls the new directory back', async t => {
  const { dir, root, run, events } = await fixture(t, true);
  const unlink = fs.promises.unlink;
  t.mock.method(fs.promises, 'unlink', async file => {
    if (file === dir + '.mjs') throw new Error('injected busy legacy file');
    return unlink(file);
  });
  await assert.rejects(run({ version: '1.1.0' }), /injected busy legacy file/);
  assert.deepEqual(await fs.promises.readdir(root), [id + '.mjs']);
  assert.equal(await fs.promises.readFile(dir + '.mjs', 'utf8'), script);
  assert.deepEqual(events, ['pause', 'resume']);
});
