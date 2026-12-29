import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createBackupAndRunStartupMigrations } from '../.runtime-ts/src/memory/schema-and-migrations.js';
import { buildProactiveMemoryRecallHint } from '../.runtime-ts/src/memory/memory-v3-intelligence.js';
import { mergeStickerLibrary } from '../.runtime-ts/src/sticker-lib.js';
import { previewProactiveTopics } from '../.runtime-ts/src/proactive-topic-preview.js';
import { parseImportedSlangPayload } from '../.runtime-ts/src/slang-packs.js';
import { resolvePriceTable, isPeakAt } from '../.runtime-ts/src/model-prices.js';

test('hot backup retains valid SQLite contents with spare capacity and after rotation', async t => {
  const stateDir = await mkdtemp(join(tmpdir(), 'hotbackup81-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.prepareCached = db.prepare.bind(db);
  db.exec("CREATE TABLE data (name TEXT); INSERT INTO data VALUES ('fixture');");
  const api = createBackupAndRunStartupMigrations({ db, stateDir, schemaVersion: 0, isClosed: () => false });
  for (const reason of ['first', 'second', 'third']) {
    const result = api.createHotBackup({ reason, maxBackups: 2 });
    assert.equal(result.ok, true, result.error);
  }
  const folder = join(stateDir, 'backups');
  const files = await readdir(folder);
  assert.equal(files.length, 2);
  for (const file of files) {
    const copy = new DatabaseSync(join(folder, file), { readOnly: true });
    try {
      assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.equal(copy.prepare('SELECT name FROM data').get().name, 'fixture');
    } finally {
      copy.close();
    }
  }
});

test('proactive recall still excludes private, recent and joke facts before ranking', () => {
  const nowMs = 1_800_000_000_000;
  const fact = { content: '春游计划', importance: 8, timelinePhase: 'future_plan' };
  const facts = [
    { ...fact, id: 1, visibility: 'private' },
    { ...fact, id: 2, updatedAt: nowMs - 500 },
    { ...fact, id: 3, confidenceLevel: 'joke' },
  ];
  assert.equal(buildProactiveMemoryRecallHint({ nowMs, facts }), null);
  assert.equal(buildProactiveMemoryRecallHint({ nowMs, facts: [...facts, { ...fact, id: 4 }] }).factId, 4);
});

test('proactive topic limits reject excessive input without reading topic history', () => {
  const args = { nowMs: 1_800_000_000_000, scope: 'qq:private:123', gate: { allowWake: true } };
  const overflow = Array.from({ length: 129 }, () => ({}));
  assert.equal(previewProactiveTopics({ ...args, boundaries: overflow }).reason, 'too_many_boundaries');
  assert.equal(previewProactiveTopics({ ...args, boundaries: overflow, feedback: overflow }).reason, 'too_much_feedback');
  const topics = [{ id: 'test', scope: args.scope }];
  const boundaries = [{ scope: args.scope, topicId: 'test' }];
  assert.equal(previewProactiveTopics({ ...args, topics, boundaries }).candidates[0].reason, 'explicit_boundary');
});

test('indexed sticker merge keeps original ordering and local custom description', () => {
  const existing = Array.from({ length: 100 }, (_, n) => ({
    id: String(1000 + n), desc: 'custom', descCustomized: true, source: 'qq',
  }));
  const fetched = existing.map(({id}) => ({ emoji_id: id, desc: 'remote' })).reverse();
  const result = mergeStickerLibrary(existing, fetched);
  assert.deepEqual(result.map(e => e.id), existing.map(e => e.id));
  assert.ok(result.every(e => e.desc === 'custom'));
  const repeat = mergeStickerLibrary([], [fetched[0], fetched[0]]);
  assert.equal(repeat.length, 1);
});

test('slang aliases and skipped counts remain compatible with legacy entries', () => {
  const { items, skipped } = parseImportedSlangPayload([
    { 词条: ' 示例 ', 含义: ' 说明 ', 用法: '测试' },
    { term: '', definition: 'missing' }, { term: 'sample', definition: 'example' },
  ]);
  assert.equal(skipped, 1);
  assert.deepEqual(items.map(({content, meaning}) => [content, meaning]), [['示例','说明'], ['sample','example']]);
});

test('pricing applies holiday exclusions and the cache-miss fallback rate', () => {
  const time = Date.parse('2025-01-05T10:00:00+08:00');
  const table = resolvePriceTable({ peakWeekdays: [7], peakWindows: [[9, 11]], holidays: [],
    models: { custom: { off: { cacheMiss: 2 } } } });
  assert.equal(table.models.custom.off.cacheWrite, 2);
  assert.equal(isPeakAt(time, table), true);
  assert.equal(isPeakAt(time, { ...table, holidays: ['2025-01-05'] }), false);
  assert.equal(isPeakAt(time, { ...table, holidays: new Set(['2025-01-05']) }), false);
});
