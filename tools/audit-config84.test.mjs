import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { atomicWriteJson, readConfigObject } from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import { createJoinRequestRoutes } from '../.runtime-ts/src/routes/join-requests.js';
import { createQzoneRoutes } from '../.runtime-ts/src/routes/qzone.js';
import { createRemoteTaskRoutes } from '../.runtime-ts/src/routes/remote-task.js';

const routes = {
  joinRequests: [createJoinRequestRoutes, 'join-requests', 'minQqLevel', 10, 'syncOnConnect', false],
  qzone: [createQzoneRoutes, 'qzone', 'dailyPostLimit', 8, 'dailyInteractLimit', 34],
  remoteTask: [createRemoteTaskRoutes, 'remote-task', 'timeoutMs', 60000, 'bootPrewarm', false],
};

function setup(t, ports = {}) {
  const ROOT = fs.mkdtempSync(join(tmpdir(), 'save84-'));
  t.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
  const file = join(ROOT, 'config.json');
  const ctx = {
    ROOT, readConfigObject, atomicWriteJson, cfg: {}, getCfg() { return this.cfg; },
    joinRequestManager: { listRequests: () => ({ counts: {} }) },
    qzoneClient: { getStatusSnapshot: async () => ({}), invalidateCookieCache() {} },
    remoteTaskRunner: { getStatusSnapshot: () => ({}) },
    ...ports,
  };
  const post = async (key, data) => {
    const [factory, route] = routes[key];
    const handle = factory(ctx);
    let reply;
    await handle({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/' + route + '/config'), {
      readBody: async () => data,
      sendJson: (body, status = 200) => { reply = { body, status }; },
    });
    assert.equal(reply.status, 200);
    return reply.body.config;
  };
  return { file, ctx, post };
}

for (const [key, [, , field, value, baseline, old]] of Object.entries(routes)) {
  test(key + ' saves against the current disk revision without an existence probe', async t => {
    const { ctx, file, post } = setup(t);
    const original = { untouched: [1, '旧'], [key]: { future: { keep: 1 }, [baseline]: old } };
    fs.writeFileSync(file, '\ufeff' + JSON.stringify(original));
    let probes = 0;
    const exists = fs.existsSync;
    t.mock.method(fs, 'existsSync', path => {
      if (path === file) probes++;
      return exists(path);
    });
    const config = await post(key, { [field]: value });
    const disk = readConfigObject(file);
    assert.equal(probes, 0);
    assert.deepEqual(disk.untouched, original.untouched);
    assert.deepEqual(disk[key].future, original[key].future);
    assert.equal(disk[key][baseline], old);
    assert.equal(disk[key][field], value);
    assert.equal(ctx.cfg[key][baseline], old);
    assert.equal(Object.hasOwn(config, 'future'), false);
  });

  test(key + ' retains a replacement live config and accepts concurrent partial edits', async t => {
    const { ctx, post, file } = setup(t);
    const oldLive = ctx.cfg;
    const gate = Promise.withResolvers();
    const delayed = post(key, gate.promise);
    ctx.cfg = { [key]: { [baseline]: old } };
    await post(key, { [baseline]: old });
    gate.resolve({ [field]: value });
    await delayed;
    assert.deepEqual(oldLive, {});
    assert.equal(ctx.cfg[key][field], value);
    assert.equal(readConfigObject(file)[key][baseline], old);
    assert.equal(readConfigObject(file)[key][field], value);
  });
}

test('read failures and invalid roots never truncate existing data or advance live settings', async t => {
  const { ctx, file, post } = setup(t);
  for (const text of ['{}', 'null', '[]', '{invalid']) {
    fs.writeFileSync(file, text);
    if (text === '{}') {
      const read = fs.readFileSync;
      const exists = fs.existsSync;
      t.mock.method(fs, 'existsSync', path => path === file ? false : exists(path));
      t.mock.method(fs, 'readFileSync', (path, ...args) => {
        if (path === file) throw Object.assign(new Error('denied'), { code: 'EACCES' });
        return read(path, ...args);
      });
    }
    await assert.rejects(post('joinRequests', { minQqLevel: 5 }));
    t.mock.restoreAll();
    assert.equal(fs.readFileSync(file, 'utf8'), text);
    assert.deepEqual(ctx.cfg, {});
  }
});

test('first write, simultaneous sections and non-file injected ports preserve sibling fields', async t => {
  const { file, post } = setup(t);
  await Promise.all(Object.entries(routes).map(([key, [, , field, value]]) => post(key, { [field]: value })));
  const disk = readConfigObject(file);
  for (const [key, [, , field, value]] of Object.entries(routes)) assert.equal(disk[key][field], value);
  let saved;
  const source = { untouched: 1 };
  const virtual = setup(t, { readConfigObject: () => source, atomicWriteJson: (_, value) => { saved = value; } });
  await virtual.post('joinRequests', { minQqLevel: 7 });
  assert.equal(saved.untouched, 1);
  assert.equal(saved.joinRequests.minQqLevel, 7);
  assert.deepEqual(source, { untouched: 1 });
});

test('a failed commit leaves live state untouched and the next request retries from disk', async t => {
  const { file, post, ctx } = setup(t);
  ctx.cfg = { qzone: { dailyPostLimit: 2 } };
  const initial = { qzone: { dailyPostLimit: 3, dailyInteractLimit: 17 }, untouched: 'old' };
  atomicWriteJson(file, initial);
  ctx.atomicWriteJson = () => { throw Error('failed commit'); };
  await assert.rejects(post('qzone', { config: { dailyPostLimit: 5 } }), /failed commit/);
  assert.deepEqual(ctx.cfg, { qzone: { dailyPostLimit: 2 } });
  assert.deepEqual(readConfigObject(file), initial);
  ctx.atomicWriteJson = atomicWriteJson;
  await post('qzone', { config: { dailyPostLimit: 5 } });
  assert.equal(readConfigObject(file).qzone.dailyInteractLimit, 17);
  assert.equal(ctx.cfg.qzone.dailyPostLimit, 5);
});

test('missing secondary resources do not make an existing config eligible for initialization', async t => {
  const { post, ctx } = setup(t, {
    readConfigObject() { throw Object.assign(Error('other resource'), { code: 'ENOENT', path: 'other.json' }); },
    atomicWriteJson() { assert.fail('must not write'); },
  });
  await assert.rejects(post('remoteTask', { timeoutMs: 120000 }), /other resource/);
  assert.deepEqual(ctx.cfg, {});
});
