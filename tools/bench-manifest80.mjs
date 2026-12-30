// Read only the built release. Verify both entry points and observe whether
// the event loop runs during a single scan. No fixed timing threshold on CI.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { verifyStagingIntegrity } from '../.runtime-ts/src/v5/update-io.js';
import { verifyStagedFiles } from '../.runtime-ts/src/v5/update-incremental.js';
import { REQUIRED_RUNTIME_FILES } from '../.runtime-ts/src/install-manifest.js';

const root = resolve('.runtime-ts');
async function sample(mode) {
  let ticks = 0;
  const start = performance.now();
  let last = start, peakGapMs = 0;
  const beat = () => {
    const now = performance.now();
    peakGapMs = Math.max(peakGapMs, now - last);
    last = now;
  };
  const timer = setInterval(() => { ticks++; beat(); }, 1);
  try {
    if (mode === 'preflight') await verifyStagedFiles(root);
    else verifyStagingIntegrity(root);
    beat();
    return { mode, ticks, durationMs: last - start, peakGapMs };
  } finally {
    clearInterval(timer);
  }
}

const samples = [];
for (let round = 0; round < 6; round++) {
  const order = round % 2 ? ['commit', 'preflight'] : ['preflight', 'commit'];
  for (const mode of order) samples.push(await sample(mode));
}
assert.equal(samples.filter(s => s.mode === 'commit' && s.ticks).length, 0);
const median = {};
for (const mode of ['preflight', 'commit']) {
  const group = samples.filter(s => s.mode === mode);
  median[mode] = {};
  for (const key of ['ticks', 'durationMs', 'peakGapMs']) {
    const ordered = group.map(s => s[key]).sort((a, b) => a - b);
    median[mode][key] = +((ordered[2] + ordered[3]) / 2).toFixed(3);
  }
}
console.log(JSON.stringify({ files: REQUIRED_RUNTIME_FILES.length, samples, median }, null, 2));
