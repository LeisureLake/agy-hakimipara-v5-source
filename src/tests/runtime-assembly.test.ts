import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describeCompatibility } from '../compatibility.js';

test('every baseline module is counted once and only documented files can fall back to 4.9.10', () => {
  const baseline = readFileSync('baseline.txt', 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter((f) => /^(src|public|desktop|sidecars|extensions|hooks)\/.*\.m?js$/.test(f));
  const manifest = JSON.parse(readFileSync('dist/migration.json', 'utf8')) as {
    rewritten: string[];
    remaining: string[];
    additions: string[];
    compatibility: unknown[];
  };
  assert.deepEqual([...manifest.rewritten, ...manifest.remaining].sort(), baseline.sort());
  assert.deepEqual(manifest.compatibility, describeCompatibility(manifest.remaining));
  assert.throws(() => describeCompatibility(['src/bridge.js']), /TypeScript/);
  for (const path of manifest.remaining) {
    assert.ok(
      readFileSync(resolve('.runtime', path)).equals(readFileSync(resolve('compat', path))),
      path,
    );
  }
  for (const path of [...manifest.rewritten, ...manifest.additions]) {
    assert.ok(existsSync(resolve('src', path.replace(/^src\//, 'core/').replace(/js$/, 'ts'))), path);
    assert.ok(existsSync(resolve('.runtime', path)), path);
  }
});
