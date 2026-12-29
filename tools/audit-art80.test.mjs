import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCrossPetArtTarGzSync, installCrossPetArtPack, getCrossPetArtInstallDir } from '../.runtime-ts/src/pet-art-store.js';

test('pet art replacement keeps the previous generation on invalid data and publication failure', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pet80-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, 'input');
  fs.mkdirSync(input);
  const image = Buffer.concat([Buffer.from('RIFF'), Buffer.from([20, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(12, 17)]);
  for (const name of ['idle', 'compact', 'happy']) fs.writeFileSync(path.join(input, name + '.webp'), image);
  const pack = buildCrossPetArtTarGzSync(input);
  const options = { stateDir: root, repo: 'example/offline', expectedSha256: pack.sha256,
    fetchImpl: async () => new Response(pack.buffer) };
  const dest = getCrossPetArtInstallDir(root);
  const pose = path.join(dest, 'idle.webp');
  await installCrossPetArtPack(options);
  assert.deepEqual(fs.readFileSync(pose), image);
  fs.writeFileSync(pose, 'old generation');
  await assert.rejects(installCrossPetArtPack({ ...options, expectedSha256: '0'.repeat(64) }), /SHA-256/);
  assert.equal(fs.readFileSync(pose, 'utf8'), 'old generation');
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === dest && path.basename(from).startsWith('.stage-crosspet-')) throw Error('publication failure');
    return rename(from, to);
  });
  await assert.rejects(installCrossPetArtPack(options), /publication failure/);
  fault.mock.restore();
  assert.equal(fs.readFileSync(pose, 'utf8'), 'old generation');
  await installCrossPetArtPack(options);
  assert.deepEqual(fs.readFileSync(pose), image);
  assert.deepEqual(fs.readdirSync(path.dirname(dest)), ['crosspet-art']);
});
