import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseTestSuiteList, runTestSuitePool } from '../scripts/run-tests.mjs';

test('standalone keeps all 196 suite paths and dispatches focused runs via the same preflight', () => {
  const pkg = JSON.parse(readFileSync('resources/package.json', 'utf8'));
  const scripts = pkg.scripts;
  assert.ok(scripts.test.startsWith('node scripts/run-tests.mjs '));
  const files = parseTestSuiteList(scripts.test);
  assert.equal(files.length, 196);
  for (const name of ['onebot', 'agy']) {
    const file = 'scripts/test-' + name + '-client.mjs';
    assert.ok(files.includes(file));
    assert.equal(scripts['test:' + name], 'node scripts/run-tests.mjs ' + file);
  }
});

test('empty and incomplete test sets fail before launching a subset', async t => {
  const rootDir = mkdtempSync(join(tmpdir(), 'hakimi-no-suites-'));
  t.after(() => rmSync(rootDir, { recursive: true, force: true }));
  writeFileSync(join(rootDir, 'present.mjs'), "import fs from 'node:fs';fs.writeFileSync('ran','1');");
  await assert.rejects(runTestSuitePool([], { rootDir }), /未选中/);
  await assert.rejects(runTestSuitePool(['present.mjs', 'missing.mjs'], { rootDir }), /check:runtime/);
  assert.equal(existsSync(join(rootDir, 'ran')), false);
});

test('test pool rejects a zero exit code accompanied by skipped or cancelled tests', async t => {
  const rootDir = mkdtempSync(join(tmpdir(), 'hakimi-no-skip-'));
  t.after(() => rmSync(rootDir, { recursive: true, force: true }));
  writeFileSync(join(rootDir, 'skipped.mjs'), "console.log('# skipped 1');");
  writeFileSync(join(rootDir, 'cancelled.mjs'), "console.log('ℹ cancelled 1');");
  const result = await runTestSuitePool(['skipped.mjs', 'cancelled.mjs'], { rootDir, concurrency: 2 });
  assert.equal(result.ok, false);
  assert.deepEqual(result.failedFiles.sort(), ['cancelled.mjs', 'skipped.mjs']);
  const ciResult = await runTestSuitePool(['skipped.mjs', 'cancelled.mjs'], {
    rootDir,
    concurrency: 2,
    allowSkip: true,
  });
  assert.equal(ciResult.ok, false);
  assert.deepEqual(ciResult.failedFiles, ['cancelled.mjs']);
});
