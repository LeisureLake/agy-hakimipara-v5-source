import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

// Compare one trusted, locally built queue module against the current build.
// All relative imports resolve against the same runtime. No runtime files are replaced.
const target = new URL('../.runtime-ts/src/bridge/qq-send-chain-and-prompt-queue.js', import.meta.url);
const [baseline, mode] = process.argv.slice(2);
assert(baseline, 'Pass a saved copy of the previous compiled queue module');
const previous = readFileSync(baseline);
const current = readFileSync(target);
const digest = (buf) => createHash('sha256').update(buf).digest('hex');
const hashes = { previous: digest(previous), current: digest(current) };

if (mode) {
  assert(mode === 'current' || mode === 'previous');
  let used = false;
  registerHooks({
    load(url, context, nextLoad) {
      if (url !== target.href) return nextLoad(url, context);
      used = true;
      return { format: 'module', source: mode === 'previous' ? previous : current, shortCircuit: true };
    },
  });
  await import('./bench-delivery.mjs');
  assert(used);
} else {
  assert.notEqual(hashes.previous, hashes.current, 'The two inputs are identical');
  const samples = { previous: [], current: [] };
  for (let i = 0; i < 10; i++) {
    for (const variant of i % 2 ? ['previous', 'current'] : ['current', 'previous']) {
      const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), baseline, variant], {
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
      });
      samples[variant].push(JSON.parse(out).runs);
    }
  }
  assert.equal(digest(readFileSync(target)), hashes.current, 'Build changed during comparison');
  assert.equal(digest(readFileSync(baseline)), hashes.previous, 'Baseline changed during comparison');
  function summarize(rows) {
    return rows[0].map(({ sessions, depth }, i) => {
      const result = { sessions, depth };
      for (const key of ['enqueueBatchMedianMs', 'waitP95Ms', 'waitP99Ms']) {
        const values = rows.map((row) => row[i][key]).sort((a, b) => a - b);
        result[key] = +((values[4] + values[5]) / 2).toFixed(4);
      }
      return result;
    });
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        hashes,
        previous: summarize(samples.previous),
        current: summarize(samples.current),
        samples,
      },
      null,
      2,
    ),
  );
}
