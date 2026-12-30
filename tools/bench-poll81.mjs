// Run on a disposable directory. The counters apply only to this process and
// only to fixture files. They never wrap the release runner.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { createDirPollFallbackWatcher, snapshotExtensionDirEntries } from '../.runtime-ts/src/extensions/loader-helpers.js';
import { createLorebookManager } from '../.runtime-ts/src/lorebook.js';

const root = await fs.promises.mkdtemp(join(tmpdir(), 'poll81-'));
try {
  const dir = join(root, 'extensions');
  const fixture = join(dir, 'fixture');
  await fs.promises.mkdir(fixture, { recursive: true });
  for (let i = 0; i < 200; i++) await fs.promises.writeFile(join(fixture, i + '.js'), 'test');
  const prev = snapshotExtensionDirEntries(dir);
  const counts = {};
  const originals = new Map();
  let watcher;
  const start = performance.now();
  let first;
  const events = [];
  try {
    for (const method of ['readdirSync', 'statSync', 'existsSync', 'readFileSync']) {
      const original = fs[method];
      originals.set(method, original);
      counts[method] = 0;
      fs[method] = function (file, ...args) {
        if (typeof file === 'string' && file.startsWith(dir)) counts[method]++;
        return original.call(fs, file, ...args);
      };
    }
    await fs.promises.writeFile(join(fixture, 'new.js'), 'test');
    watcher = createDirPollFallbackWatcher(dir, prev, (event, name) => {
      first ??= performance.now() - start;
      events.push([event, name]);
    });
    for (let i = 0; i < 500 && !events.length; i++) await delay(10);
    await delay(250);
  } finally {
    watcher?.close();
    for (const [method, original] of originals) fs[method] = original;
  }
  assert.deepEqual(events, [['change', 'fixture']]);
  assert.equal(Object.values(counts).reduce((sum, n) => sum + n, 0), 0,
    'Background scans must not perform synchronous file operations');
  const book = createLorebookManager({ stateDir: root });
  const input = Array.from({ length: 120 }, (_, index) =>
    ({ constant: true, content: 'entry ' + index + ' {{char}} ' + 'x'.repeat(36), priority: index % 7 }));
  const { added } = book.saveEntriesForRole('global', input);
  const run = () => book.buildPromptInjection({ maxChars: 200, charName: 'M' });
  const expected = run();
  const samples = [];
  for (let i = 0; i < 7; i++) {
    const tick = performance.now();
    for (let j = 0; j < 12; j++) assert.equal(run(), expected);
    samples.push((performance.now() - tick) / 12);
  }
  console.log(JSON.stringify({ counts, firstEventMs: first, events, added, expected,
    medianMsPerPrompt: samples.sort((a, b) => a - b)[3] }, null, 2));
} finally {
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 3 });
}
