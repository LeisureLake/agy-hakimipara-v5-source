import { execFileSync } from 'node:child_process';

// Use separate Node test workers so database fixtures and global state never cross suites.
execFileSync(process.execPath, [
  '--import',
  './dist/test-environment.js',
  '--test',
  'dist/standalone.test.js',
  'dist/tests/incoming-reply.test.js',
  'dist/tests/extension-publish.test.js',
  'dist/tests/memory-selection.test.js',
  'dist/tests/upgrade-integrity.test.js',
  'dist/tests/snapshot.test.js',
  'dist/tests/bridge-parity.test.js',
  'dist/tests/memory-parity.test.js',
  'dist/tests/memory-worker.test.js',
], {
  stdio: 'inherit',
  env: { ...process.env, HAKIMIPARA_TEST_STANDALONE: '1' },
});
