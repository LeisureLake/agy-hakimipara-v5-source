import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSqliteMemorySchema } from '../.runtime-ts/src/memory/schema-and-migrations.js';
import { queryGroupRecapStats } from '../.runtime-ts/src/v5/group-recap-stats.js';
import { extractGroupInsights } from '../.runtime-ts/src/v5/group-recap-insights.js';

const group = 'qq:group:10001';
const names = ['A', 'B', 'C'];
const texts = ['publicword', '哈哈', '+1', 'password123', '笑死', '666', 'publicword secret', 'publicword secret'];
const rows = texts.map((text, i) => ({ name: names[i%3], text, created_at: Date.now() - 10000 + i }));

test('insights never treat a reaction or a sanitized match as permission to quote', () => {
  const hidden = extractGroupInsights(rows);
  assert.deepEqual(hidden.goldenQuotes, []);
  assert.deepEqual(hidden.hotTopics, []);
  const sanitized = extractGroupInsights([{ ...rows[0], text: 'publicword[CQ:at,qq=123]' }, ...rows.slice(1)], new Set(['publicword']));
  assert.deepEqual(sanitized.goldenQuotes, []);
  assert.doesNotMatch(JSON.stringify(sanitized), /password|secret|123/);
});

test('group worker keeps pairs scoped, reveals only explicit public terms and drops revoked quotes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'insights129-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));
  const db = new DatabaseSync(join(dir, 'memory-v2.sqlite'));
  try {
    initSqliteMemorySchema(db);
    const insert = db.prepare('INSERT INTO raw_events(scope,group_id,nickname,text,created_at) VALUES(?,?,?,?,?)');
    for (let i = 0; i < 3; i++) {
      for (const row of rows) {
        insert.run(group, '10001', row.name, row.text, row.created_at + 10*i);
        insert.run(group, '99999', 'mismatch', row.text, row.created_at + 10*i);
        insert.run('group:20002', '20002', 'other', row.text, row.created_at + 10*i);
      }
    }
  } finally { db.close(); }
  const file = join(dir, 'slang.json');
  await writeFile(file, JSON.stringify([
    { scope: group, content:'publicword', status:'confirmed', visibility:'public' },
    { scope: group, content:'secret', status:'confirmed', visibility:'private' },
    { scope:'group:20002', content:'password123', status:'confirmed', visibility:'public' },
  ]));
  const stats = await queryGroupRecapStats(dir,group);
  assert.equal(stats.totalMessages,24);
  assert.deepEqual(stats.hotTopics[0].keywords,['publicword']);
  assert.deepEqual(stats.goldenQuotes,[{ quote:'publicword', speaker:'A', reactions:2 }]);
  assert.ok(stats.topPairs.some(p => p.a === 'A' && p.b === 'B'));
  assert.doesNotMatch(JSON.stringify(stats),/secret|password|mismatch|other/);
  await writeFile(file, '[]');
  const revoked = await queryGroupRecapStats(dir,group);
  assert.deepEqual(revoked.goldenQuotes,[]);
  assert.deepEqual(revoked.hotTopics,[]);
  assert.deepEqual(revoked.topPairs,stats.topPairs);
});
