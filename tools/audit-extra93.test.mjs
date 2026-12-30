import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile, readdir, symlink, utimes } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { tmpdir } from 'node:os';
import { detectSystemBrowserBinary, isAllowedBrowserBinaryPath, saveCapturedAudio } from '../.runtime-ts/src/douyin/cdp-helpers-and-capture.js';
import { createOneBotDiscoveryTools } from '../.runtime-ts/src/onebot/presets-and-local-discovery.js';
import { getCrossPetArtInstallDir, uninstallCrossPetArtPack } from '../.runtime-ts/src/pet-art-store.js';
import { createTranscriptFileWatcher, transcriptWatchDirs } from '../.runtime-ts/src/client-ls/transcript-and-trajectory.js';
import { findLocalChromiumAppBinary } from '../.runtime-ts/src/routes/desktop-pet.js';
import { discoverLocalFfmpegBinary } from '../.runtime-ts/src/v5/voice-ffmpeg.js';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'audit-extra93-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  return root;
}

test('preferred browser discovery accepts a regular file but not a directory', async t => {
  const root = await fixture(t);
  const candidate = join(root, 'chrome.exe');
  await mkdir(candidate);
  assert.equal(isAllowedBrowserBinaryPath(candidate), false);
  await rm(candidate, { recursive: true });
  await writeFile(candidate, '');
  assert.equal(isAllowedBrowserBinaryPath(candidate), true);
  assert.equal(detectSystemBrowserBinary(candidate), candidate);
});

test('desktop popup browser discovery never launches a process', async t => {
  const root = await fixture(t);
  if (process.platform === 'win32') {
    const keys = ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'];
    const previous = keys.map(key => process.env[key]);
    const dir = join(root, 'Microsoft', 'Edge', 'Application');
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'msedge.exe');
    await writeFile(file, '');
    try {
      for (const key of keys) process.env[key] = root;
      assert.equal(findLocalChromiumAppBinary(), file);
    } finally {
      keys.forEach((key, index) => {
        if (previous[index] == null) delete process.env[key];
        else process.env[key] = previous[index];
      });
    }
  } else {
    const detected = findLocalChromiumAppBinary();
    assert.ok(detected === '' || isAbsolute(detected));
  }
});

test('synthetic byte cache keeps the newest 20 files and preserves unrelated files', async t => {
  const root = await fixture(t);
  const dir = join(root, 'cache');
  const bytes = Buffer.alloc(257);
  const payload = bytes.toString('base64');
  const state = { fixture: true };
  assert.equal(saveCapturedAudio(dir, '', 1, state).reason, 'invalid_audio_size');
  assert.deepEqual(await readdir(root), []);
  const first = saveCapturedAudio(dir, payload, 1, state);
  assert.equal(first.ok, true);
  await utimes(first.filePath, 1000000000, 1000000000);
  await writeFile(join(dir, 'notes.txt'), 'keep');
  for (let i = 0; i < 19; i++) {
    await writeFile(join(dir, 'aud_' + i.toString(16).padStart(12, '0') + '.webm'), '');
  }
  const last = saveCapturedAudio(dir, payload, 1, state);
  assert.equal(last.ok, true);
  assert.equal(last.state, state);
  assert.deepEqual(await readFile(last.filePath), bytes);
  assert.equal((await readdir(dir)).length, 21);
  await assert.rejects(readFile(first.filePath), { code: 'ENOENT' });
  assert.equal(await readFile(join(dir, 'notes.txt'), 'utf8'), 'keep');
});

test('OneBot discovery only inspects a synthetic configuration directory, without live probes', async t => {
  const root = await fixture(t);
  const { inspectLocalOneBotConfigFile } = createOneBotDiscoveryTools({});
  await writeFile(join(root, 'unrelated.json'), '{}');
  assert.equal(inspectLocalOneBotConfigFile(root).ok, false);
  await writeFile(join(root, 'onebot_fixture.json'), JSON.stringify({ ws_port: 10101 }));
  const result = inspectLocalOneBotConfigFile(root);
  assert.equal(result.ok, true);
  assert.equal(result.fileName, 'onebot_fixture.json');
  assert.equal(result.wsUrl, 'ws://127.0.0.1:10101');
});

test('art uninstall refuses nested reparse points before following or unlinking them', async t => {
  const root = await fixture(t);
  const stateDir = join(root, 'state');
  const pack = getCrossPetArtInstallDir(stateDir);
  const outside = join(root, 'untouched');
  await mkdir(pack, { recursive: true });
  await mkdir(outside);
  await writeFile(join(outside, 'marker'), 'keep');
  await symlink(outside, join(pack, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => uninstallCrossPetArtPack({ stateDir }), /重解析点|符号链接/);
  assert.deepEqual(await readdir(pack), ['linked']);
  assert.equal(await readFile(join(outside, 'marker'), 'utf8'), 'keep');
});

test('watcher attaches to a synthetic transcript and cleanly releases pending waits', async t => {
  const root = await fixture(t);
  const cid = 'fixture93';
  const [dir] = await transcriptWatchDirs(cid, root);
  await mkdir(dir, { recursive: true });
  const watcher = createTranscriptFileWatcher(cid, root);
  try {
    const wait = watcher.wait(3000);
    await writeFile(join(dir, 'transcript.jsonl'), '{}\n');
    assert.equal(await wait, 'fs_event');
  } finally {
    watcher.close();
  }
  assert.equal(await watcher.wait(), 'closed');
});

test('local ffmpeg discovery in a scoped extra root does not require a drive scan', async t => {
  const root = await fixture(t);
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const binary = join(root, name);
  await writeFile(binary, '');
  const result = discoverLocalFfmpegBinary({ homeDir: root, extraRoots: [binary], includeDriveScan: false, env: {} });
  assert.equal(result?.path, binary);
});
