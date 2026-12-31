import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPublicRepos, projects } from './release-control.mjs';
import { preserveMain } from './release-artifact.mjs';

test('both public repositories must be verified before delivery', () => {
  const seen = [];
  checkPublicRepos('.', (_, project) => { seen.push(project); return 'public'; });
  assert.deepEqual(seen, Object.values(projects));
  for (const denied of seen) {
    assert.throws(() => checkPublicRepos('.', (_, p) => p === denied ? 'private' : 'public'), /not-public/);
  }
});

test('main-only edits cannot be silently replaced by generated files', () => {
  const files = new Map([['example', Buffer.from('generated')]]);
  assert.throws(() => preserveMain(files, new Map([['example', Buffer.from('main')]])), /main-conflict/);
  assert.throws(() => preserveMain(files, new Map([['scripts/test-second-batch.mjs', Buffer.from('unknown')]])), /main-conflict/);
  assert.deepEqual(preserveMain(files, new Map(files)), ['example']);
});
