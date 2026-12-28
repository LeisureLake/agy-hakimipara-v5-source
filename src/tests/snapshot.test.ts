import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshot } from '../snapshot.js';
test('failed imports leave no published or temporary data and no nested paths', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'v5-copy-')),
    src = join(base, 'v4'),
    dst = join(base, 'preview');
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(src);
  writeFileSync(join(src, 'config.json'), '{');
  assert.throws(() => snapshot(src, join(src, 'nested', 'v5')), /源目录内/);
  assert.equal(existsSync(join(src, 'nested')), false);
  assert.throws(() => snapshot(src, dst), SyntaxError);
  assert.deepEqual(readdirSync(base), ['v4']);
  writeFileSync(join(src, 'config.json'), '{}');
  mkdirSync(join(src, 'extensions'));
  mkdirSync(join(src, 'state'));
  for (const name of ['extensions/yarn.lock', 'state/bridge.pid', 'unknown.txt'])
    writeFileSync(join(src, name), 'test');
  const report = snapshot(src, dst);
  assert.deepEqual(report.excluded.sort(), ['state/bridge.pid', 'unknown.txt']);
  assert.equal(report.copied, 2);
  assert.equal(readFileSync(join(dst, 'extensions/yarn.lock'), 'utf8'), 'test');
});

test('offline snapshot refuses an interrupted migration without changing its journal', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'snapshot-journal-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const src = join(base, 'data');
  const journal = join(src, '.hakimi-import-pending');
  mkdirSync(journal, { recursive: true });
  writeFileSync(join(src, 'config.json'), '{"rev":1}');
  writeFileSync(join(src, 'slang.json'), '[2]');
  writeFileSync(join(journal, '0.old'), '[1]');
  assert.throws(() => snapshot(src, join(base, 'preview')), /未完成的迁移/);
  assert.deepEqual(readdirSync(base), ['data']);
  assert.equal(readFileSync(join(journal, '0.old'), 'utf8'), '[1]');
  assert.equal(readFileSync(join(src, 'slang.json'), 'utf8'), '[2]');
});
