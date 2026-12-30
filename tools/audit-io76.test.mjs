import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { extractPublicVideo, pruneExtractedVideoCache } from '../.runtime-ts/src/v5/public-video-engine.js';
import { prepareNativeVideoFile, prepareNativeAudioFile, pruneMediaCache } from '../.runtime-ts/src/native-media.js';

const video = Buffer.concat([Buffer.from('0000ftypisom0000'), Buffer.alloc(65536)]);
const audio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(4096)]);
const page = 'https://example.org/watch';
function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'media-io76-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  let count = 0;
  return {
    dir, requests: () => count,
    options: {
      stateDir: dir,
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async url => {
        count++;
        return { statusCode: 200, buffer: url === page ? Buffer.from('<video src="https://example.org/clip.mp4">') : video };
      },
    },
  };
}

// Only observe calls targeting the temporary cache. Node's own module loader
// can still use synchronous I/O unrelated to a media request.
function observeSync(t, dir) {
  const calls = [];
  for (const op of ['statSync', 'lstatSync', 'realpathSync', 'mkdirSync', 'openSync', 'readFileSync',
    'writeFileSync', 'renameSync', 'unlinkSync', 'readdirSync', 'rmSync', 'existsSync']) {
    const original = fs[op];
    t.mock.method(fs, op, function (...args) {
      if (String(args[0]).startsWith(dir)) calls.push(op);
      return Reflect.apply(original, fs, args);
    });
  }
  return calls;
}

test('cold and warm public media requests share bytes without synchronous disk access', async t => {
  const { dir, options, requests } = fixture(t);
  const sync = observeSync(t, dir);
  const results = await Promise.all(Array.from({ length: 10 }, () => extractPublicVideo(page, options)));
  assert.equal(requests(), 2);
  assert.equal(results.filter(r => !r.cached).length, 1);
  assert.equal(new Set(results.map(r => r.filePath)).size, 1);
  assert.deepEqual(await fs.promises.readFile(results[0].filePath), video);
  assert.deepEqual(sync, []);
});

test('abort while staging cache metadata leaves no temporary file and permits retry', async t => {
  const { dir, options } = fixture(t);
  const controller = new AbortController();
  const write = fs.promises.writeFile;
  t.mock.method(fs.promises, 'writeFile', async (file, ...args) => {
    await write(file, ...args);
    if (String(file).startsWith(dir) && String(file).endsWith('.json')) controller.abort();
  });
  await assert.rejects(extractPublicVideo(page, { ...options, signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(await fs.promises.readdir(join(dir, 'media-cache', 'extracted-videos')), []);
  assert.equal((await extractPublicVideo(page, options)).cached, false);
});

test('native hot reads share cleanup and preserve the synchronous maintenance contract', async t => {
  const { dir } = fixture(t);
  const key = data => createHash('sha1').update(data).digest('hex').slice(0, 16);
  const files = ['vid_' + key(video) + '.mp4', 'aud_' + key(audio) + '.mp3'];
  const old = join(dir, 'aud_0123456789abcdef_s10_t15.mp3');
  fs.writeFileSync(join(dir, files[0]), video);
  fs.writeFileSync(join(dir, files[1]), audio);
  fs.writeFileSync(old, audio);
  fs.utimesSync(old, 1, 1);
  const scan = t.mock.method(fs.promises, 'readdir');
  const sync = observeSync(t, dir);
  const rows = await Promise.all(Array.from({ length: 16 }, (_, i) => i % 2
    ? prepareNativeAudioFile({ buffer: audio, cacheDir: dir })
    : prepareNativeVideoFile({ buffer: video, cacheDir: dir })));
  assert.ok(rows.every(r => r.ok && r.fromCache));
  assert.equal(scan.mock.callCount(), 1);
  assert.deepEqual(sync, []);
  assert.deepEqual((await fs.promises.readdir(dir)).sort(), files.sort());
  assert.deepEqual(pruneMediaCache(dir, { maxTotalBytes: 1, maxAgeMs: 0 }), { remaining: 0, removed: 2, totalBytes: 0 });
  assert.equal(pruneExtractedVideoCache(dir), undefined);
});
