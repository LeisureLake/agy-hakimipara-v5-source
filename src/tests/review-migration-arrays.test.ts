import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createConfigSnapshotManager, MIGRATION_BUNDLE_FORMAT } from '../core/config-snapshots.js';

function fixture(t: TestContext, entries: unknown[]) {
  const dataDir = mkdtempSync(join(tmpdir(), 'review-array-migration-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const filename = join(dataDir, 'config.json');
  writeFileSync(filename, JSON.stringify({ entries }));
  const manager = createConfigSnapshotManager({ dataDir });
  return {
    manager,
    read: () => JSON.parse(readFileSync(filename, 'utf8')).entries as unknown[],
    apply: (rows: unknown[], mergeSecretsFromCurrent = true) => manager.importMigrationBundle(
      { format: MIGRATION_BUNDLE_FORMAT, config: { entries: rows } },
      { mergeSecretsFromCurrent },
    ),
  };
}

test('redacted export retains nested machine paths after a reorder using stable ids', t => {
  const original = [
    { id: 'a', label: 'left', tools: [{ id: 0, binaryPath: 'demo-left' }] },
    { id: 1, label: 'right', settings: { workspaceDir: 'demo-right' } },
  ];
  const { manager, read } = fixture(t, original);
  const bundle = JSON.parse(JSON.stringify(manager.exportMigrationBundle()));
  assert.equal(bundle.config.entries[0].tools[0].binaryPath, '');
  assert.equal(bundle.config.entries[1].settings.workspaceDir, '');
  bundle.config.entries.reverse();
  const result = manager.importMigrationBundle(bundle);
  assert.equal(result.retainedFields, 2);
  assert.deepEqual(read(), [...original].reverse());
});

test('ambiguous rows, different destinations and removed entries do not inherit local settings', t => {
  const local = [
    { id: 'duplicate', binaryPath: 'first' }, { id: 'duplicate', binaryPath: 'second' },
    { id: 'repeated', binaryPath: 'third' }, { binaryPath: 'missing' }, { id: ' ', binaryPath: 'blank' },
    { id: 3, binaryPath: 'numeric' }, { id: 'same', target: { provider: 'first' }, binaryPath: 'private' },
    { id: 'removed', binaryPath: 'removed' },
  ];
  const incoming = [
    { id: 'duplicate', binaryPath: '' }, { id: 'repeated', binaryPath: '' }, { id: 'repeated', binaryPath: '' },
    { binaryPath: '' }, { id: ' ', binaryPath: '' }, { id: '3', binaryPath: '' },
    { id: 'same', target: { provider: 'second' }, binaryPath: '' }, null, 'note',
  ];
  const { apply, read } = fixture(t, local);
  assert.equal(apply(incoming).retainedFields, 0);
  assert.deepEqual(read(), incoming);
});

test('explicit paths and the opt-out override local array defaults', t => {
  const { apply, read } = fixture(t, [{ id: 'one', binaryPath: 'old', workspaceDir: 'local' }]);
  const incoming = [{ id: 'one', binaryPath: 'new', workspaceDir: '' }];
  assert.equal(apply(incoming).retainedFields, 1);
  assert.deepEqual(read(), [{ id: 'one', binaryPath: 'new', workspaceDir: 'local' }]);
  assert.equal(apply(incoming, false).retainedFields, 0);
  assert.deepEqual(read(), incoming);
});
