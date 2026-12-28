// Uses only disposable synthetic data. Run after npm run build:standalone.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createConfigSnapshotManager as current } from '../.runtime-ts/src/config-snapshots.js';
const commit = '8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
const git = (...args) => execFileSync('git', ['-C', '../agyhakimipara', ...args]);
assert.equal(String(git('rev-parse', 'v4.9.10^{commit}')).trim(), commit);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-migration-check-'));
try {
  const moduleFile = path.join(root, 'original.mjs');
  fs.writeFileSync(moduleFile, git('show', commit + ':src/config-snapshots.js'));
  const { createConfigSnapshotManager: legacy } = await import(pathToFileURL(moduleFile).href);
  const report = { commit, runs: [] };
  const roles = {
    'ok.md': 'hello',
    'a..b.md': 'two dots',
    '日本語カナ.md': 'カナ',
    'big.md': '字'.repeat(180000),
  };
  const config = { consolePort: 32101, custom: { nested: [1, true, '中文'] } };
  const slang = [{ word: '测试', meaning: 'sample' }];
  for (const [name, from, to, expected] of [
    ['4.9.10 → 5.0', legacy, current, ['a..b.md', 'ok.md']],
    ['5.0 → 4.9.10', current, legacy, ['big.md', 'ok.md']],
    ['5.0 → 5.0', current, current, Object.keys(roles).sort()],
  ]) {
    const dir = fs.mkdtempSync(path.join(root, 'pair-')),
      dataDir = path.join(dir, 'source'),
      target = path.join(dir, 'destination');
    fs.mkdirSync(path.join(dataDir, 'roles'), { recursive: true });
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify(config));
    fs.writeFileSync(path.join(dataDir, 'slang.json'), JSON.stringify(slang));
    for (const [n, text] of Object.entries(roles)) fs.writeFileSync(path.join(dataDir, 'roles', n), text);
    const data = from({ dataDir }).exportMigrationBundle();
    const receiver = to({ dataDir: target });
    const result = receiver.importMigrationBundle(JSON.parse(JSON.stringify(data)));
    assert.equal(result.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, 'config.json'))), config);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, 'slang.json'))), slang);
    const imported = fs.readdirSync(path.join(target, 'roles')).sort();
    assert.deepEqual(imported, expected);
    for (const n of imported) assert.equal(fs.readFileSync(path.join(target, 'roles', n), 'utf8'), roles[n]);
    const reexported = Object.keys(receiver.exportMigrationBundle().roles).sort();
    if (to === legacy) assert.deepEqual(reexported, ['ok.md']);
    else assert.deepEqual(reexported, imported);
    report.runs.push({
      name,
      configMatches: true,
      slangMatches: true,
      exported: Object.keys(data.roles),
      imported,
      reexported,
      warnings: data.legacyRoleWarnings ?? [],
    });
  }
  fs.writeFileSync('docs/optimization-migration.json', JSON.stringify(report, null, 2) + '\n');
  console.log(
    'Migration comparison passed',
    report.runs.map((r) => [r.name, r.imported.length, r.reexported.length]),
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
