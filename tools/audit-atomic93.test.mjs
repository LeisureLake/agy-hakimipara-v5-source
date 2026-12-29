import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { atomicWriteJson, registerConfigSnapshotHook, readJsonSafe } from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import { handleUiPrefs } from '../.runtime-ts/src/v5/admin-appearance.js';
import { DEFAULT_UI_OPTICS } from '../.runtime-ts/src/v5/ui-preferences.js';
import { createWallpaperStore } from '../.runtime-ts/src/v5/routes-wallpaper-routes-services.js';

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'atomic93-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'ui-prefs.json');
  const call = async (body, writer = atomicWriteJson) => {
    let result;
    await handleUiPrefs({
      STATE_DIR: root, ROOT: root, DEFAULT_UI_OPTICS,
      req: { method: 'POST', headers: {} }, url: new URL('http://localhost/api/ui-prefs'),
      readBody: async () => body, sendJson: x => { result = x; }, atomicWriteJson: writer,
    });
    assert.equal(result.ok, true);
  };
  return { root, file, call };
}

const fail = code => { throw Object.assign(new Error(code), { code }); };

test('appearance POST keeps retry budget and pumps timers during Windows sharing violations', async t => {
  const { root, file, call } = fixture(t);
  const counters = { sync: [0, 0], async: [0, 0] };
  for (const [mode, api, rename, write] of [
    ['sync', fs, 'renameSync', 'writeFileSync'], ['async', fs.promises, 'rename', 'writeFile'],
  ]) {
    const move = api[rename].bind(api);
    const save = api[write].bind(api);
    t.mock.method(api, rename, (tmp, target) => {
      if (target !== file) return move(tmp, target);
      counters[mode][0]++;
      fail('EBUSY');
    });
    t.mock.method(api, write, (target, ...args) => {
      if (target === file && ++counters[mode][1] < 3) fail('EACCES');
      return save(target, ...args);
    });
  }
  for (const [mode, writer] of [['sync', (f,v) => atomicWriteJson(f,v)], ['async', atomicWriteJson]]) {
    let last = performance.now(), maxGap = 0, beats = 0;
    const tick = () => {
      const now = performance.now();
      maxGap = Math.max(maxGap, now - last);
      last = now;
      beats++;
    };
    const timer = setInterval(tick, 5);
    const start = performance.now();
    try { await call({ optics: { frost: 12 } }, writer); }
    finally { clearInterval(timer); }
    tick();
    console.log({ mode, ms: Math.round(last - start), maxGap: Math.round(maxGap), beats, attempts: counters[mode] });
    assert.deepEqual(counters[mode], [4, 3]);
    if (mode === 'async') assert.ok(beats > 5);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).optics.frost, 12);
    assert.deepEqual(fs.readdirSync(root), ['ui-prefs.json']);
  }
});

test('strict publish leaves original bytes untouched, cleans temp, rejects permanent errors without retry', async t => {
  const { root, file } = fixture(t);
  fs.writeFileSync(file, 'old');
  let code = 'EPERM', count = 0;
  t.mock.method(fs.promises, 'rename', async () => { count++; fail(code); });
  await assert.rejects(atomicWriteJson.async(file, {}, { allowInPlace: false }), { code });
  assert.equal(count, 4);
  code = 'ENOSPC';
  await assert.rejects(atomicWriteJson.async(file, {}), { code });
  assert.equal(count, 5);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(root), ['ui-prefs.json']);
});

test('appearance and wallpaper serialize updates, detect stale edits and recover after a failed write', async t => {
  const { root, file, call } = fixture(t);
  const store = createWallpaperStore({ STATE_DIR: root, readJsonSafe, atomicWriteJson });
  const original = await store.readWallpaperState();
  const move = fs.promises.rename.bind(fs.promises);
  const blocked = Promise.withResolvers();
  let attempts = 0;
  t.mock.method(fs.promises, 'rename', async (...args) => {
    if (++attempts === 1) fail('ENOSPC');
    if (attempts === 2) { blocked.resolve(); await sleep(40); }
    return move(...args);
  });
  await assert.rejects(call({ optics: { frost: 6 } }), { code: 'ENOSPC' });
  const pending = call({ optics: { frost: 11 } });
  await blocked.promise;
  const first = store.writeWallpaperState({ ...original, customFolders: [root] }, original);
  const second = store.writeWallpaperState(original, original);
  await pending;
  assert.ok(await first);
  assert.equal(await second, null);
  assert.deepEqual((await store.readWallpaperState()).customFolders, [root]);
  assert.equal(readJsonSafe(file, {}).optics.frost, 11);
  assert.deepEqual(fs.readdirSync(root), ['ui-prefs.json']);
});

test('async and legacy JSON commits preserve snapshot target, format and synchronous return', async t => {
  const { root, file } = fixture(t);
  const calls = [];
  registerConfigSnapshotHook(file, (...args) => calls.push(args));
  t.after(() => registerConfigSnapshotHook('', null));
  const data = { name: '中文' };
  assert.equal(atomicWriteJson(file, data), undefined);
  const bytes = fs.readFileSync(file);
  await atomicWriteJson.async(join(root, 'other.json'), data);
  await atomicWriteJson.async(file, data);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.deepEqual(calls, [[file, 'auto_save'], [file, 'auto_save']]);
});
