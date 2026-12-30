// Synthetic pack only. No network, no user profile, no real art or updates.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { mock } from 'node:test';
import { buildCrossPetArtTarGzSync, installCrossPetArtPack, inspectCrossPetArtPack } from '../.runtime-ts/src/pet-art-store.js';

const root = fs.mkdtempSync(join(tmpdir(), 'pack83-'));
const files = 238;
const stats = [];
async function run(options) {
  const calls = { writeFileSync: 0, unlinkSync: 0, readdirSync: 0, lstatSync: 0, renameSync: 0 };
  for (const key of Object.keys(calls)) {
    const original = fs[key];
    mock.method(fs, key, (file, ...args) => {
      if (String(file).startsWith(root)) calls[key]++;
      return original(file, ...args);
    });
  }
  const start = performance.now();
  let previous = start, gap = 0, ticks = 0;
  const tick = () => {
    const now = performance.now();
    gap = Math.max(gap, now - previous);
    previous = now;
    ticks++;
  };
  const timer = setInterval(tick, 2);
  let result;
  try {
    result = await installCrossPetArtPack(options);
    tick();
  } finally {
    clearInterval(timer);
    mock.restoreAll();
  }
  assert.equal(result.installedWebpCount, files);
  assert.deepEqual(result.artPack, inspectCrossPetArtPack(root));
  stats.push({ calls, ticks, maxGapMs: +gap.toFixed(3), durationMs: +(previous - start).toFixed(3) });
}

try {
  const input = join(root, 'input');
  fs.mkdirSync(input);
  const image = Buffer.alloc(24 * 1024, 17);
  image.write('RIFF');
  image.writeUInt32LE(image.length - 8, 4);
  image.write('WEBPVP8 ', 8);
  for (let i = 0; i < files; i++) {
    image.writeUInt32LE(i, 16);
    fs.writeFileSync(join(input, (['idle','compact'][i] ?? 'pose' + i) + '.webp'), image);
  }
  const pack = buildCrossPetArtTarGzSync(input);
  const options = { stateDir: root, repo: 'example/offline', expectedSha256: pack.sha256,
    fetchImpl: async () => new Response(pack.buffer) };
  for (let pass = 0; pass < 4; pass++) {
    await pause(20);
    await run(options);
  }
  assert.deepEqual(fs.readdirSync(join(root, 'pet-assets')), ['crosspet-art']);
  console.log(JSON.stringify({ files, sha256: pack.sha256, initial: stats[0], replacements: stats.slice(1) }));
} finally {
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 3 });
}
