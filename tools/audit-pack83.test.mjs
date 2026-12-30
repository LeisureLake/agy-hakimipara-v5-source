import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCrossPetArtTarGzSync, installCrossPetArtPack, inspectCrossPetArtPack } from '../.runtime-ts/src/pet-art-store.js';
import { extractTarGzBufferSync } from '../.runtime-ts/src/self-updater.js';
import * as tar from '../.runtime-ts/src/v5/update-tar.js';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'art83-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
  const input = path.join(root, 'input');
  fs.mkdirSync(input);
  const image = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(12, 17)]);
  for (const name of ['idle', 'compact', ...Array.from({ length: 64 }, (_, i) => 'pose' + i)]) {
    fs.writeFileSync(path.join(input, name + '.webp'), image);
  }
  const pack = buildCrossPetArtTarGzSync(input);
  const opts = { stateDir: root, repo: 'example/offline', expectedSha256: pack.sha256,
    fetchImpl: async () => new Response(pack.buffer) };
  return { root, opts, pack };
}

test('art installs do not synchronously unpack, rescan or recursively remove the previous generation', async t => {
  const { root, opts } = fixture(t);
  const hits = [];
  for (const name of ['writeFileSync', 'unlinkSync', 'readdirSync', 'rmdirSync']) {
    const original = fs[name];
    t.mock.method(fs, name, (file, ...args) => {
      if (String(file).startsWith(root)) hits.push(name);
      return original(file, ...args);
    });
  }
  const first = await installCrossPetArtPack(opts);
  const second = await installCrossPetArtPack(opts);
  t.mock.restoreAll();
  assert.equal(hits.length, 0, JSON.stringify(hits.slice(0, 4)));
  assert.deepEqual(first.artPack, second.artPack);
  assert.deepEqual(second.artPack, inspectCrossPetArtPack(root));
  assert.equal(second.installedWebpCount, 66);
  assert.deepEqual(fs.readdirSync(path.join(root, 'pet-assets')), ['crosspet-art']);
});

test('worker preserves the legacy tar layout, slice boundaries and errors', async t => {
  const { root, pack } = fixture(t);
  const bytes = Buffer.concat([Buffer.alloc(11), pack.buffer, Buffer.alloc(7, 12)]).subarray(11, 11 + pack.buffer.length);
  const left = path.join(root, 'legacy');
  const right = path.join(root, 'async');
  const expected = extractTarGzBufferSync(bytes, left);
  const result = await tar.extractTarGzBuffer(bytes, right);
  assert.deepEqual(result, expected);
  assert.deepEqual(fs.readdirSync(right).sort(), fs.readdirSync(left).sort());
  for (const name of fs.readdirSync(left)) assert.deepEqual(fs.readFileSync(path.join(right, name)), fs.readFileSync(path.join(left, name)));
  assert.deepEqual(bytes, pack.buffer);
  await assert.rejects(tar.extractTarGzBuffer(Buffer.from('corrupt'), right), /header|gzip|compressed/i);
});

test('a stage creation collision never removes a directory belonging to someone else', async t => {
  const { opts } = fixture(t);
  const mkdir = fs.promises.mkdir;
  let marker;
  t.mock.method(fs.promises, 'mkdir', async (dir, options) => {
    if (path.basename(dir).startsWith('.stage-crosspet-')) {
      await mkdir(dir);
      marker = path.join(dir, 'other');
      await fs.promises.writeFile(marker, 'keep');
    }
    return mkdir(dir, options);
  });
  await assert.rejects(installCrossPetArtPack(opts), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(marker, 'utf8'), 'keep');
});
