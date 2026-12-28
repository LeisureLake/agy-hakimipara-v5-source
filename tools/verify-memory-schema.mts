import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

type Schema = typeof import('../src/core/memory/schema-and-migrations.js');
const git = (...args: string[]) => execFileSync('git', ['-C', '../agyhakimipara', ...args]);
const id = git('rev-parse', 'v4.9.10^{commit}').toString().trim();
assert.equal(id, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');
const dir = fs.mkdtempSync(path.resolve('.schema-test-'));
try {
  const file = 'src/memory/schema-and-migrations.js';
  const ref = path.join(dir, 'reference.mjs');
  fs.writeFileSync(ref, git('show', id + ':' + file));
  const original: Schema = await import(pathToFileURL(ref).href);
  const current: Schema = await import(pathToFileURL(path.resolve('.runtime-ts', file)).href);
  const baseline = exercise(original, original);
  for (const [writer, reader] of [
    [original, current],
    [current, original],
    [current, current],
  ] as const)
    assert.deepEqual(exercise(writer, reader), baseline);
  console.log(
    'SQLite matched',
    baseline.length,
    'schema entries, legacy profile backfill, trigger replacement, rollback and idempotent reopen',
  );
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}

function exercise(writer: Schema, reader: Schema) {
  const db = new DatabaseSync(':memory:');
  const schema = () =>
    db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
  const row = () => db.prepare("SELECT nickname,profile_gen FROM member_profiles WHERE user_id='2'").get();
  try {
    writer.initSqliteMemorySchema(db);
    const fresh = schema();
    db.exec(`
 DROP TRIGGER trg_member_profiles_gen;
 INSERT INTO member_profiles(group_id,user_id,nickname) VALUES('1','2','旧昵称');
 DROP TRIGGER trg_facts_au;
 CREATE TRIGGER trg_facts_au AFTER UPDATE ON memory_facts BEGIN SELECT 1; END;
 CREATE TRIGGER interrupt_backfill BEFORE UPDATE OF profile_gen ON member_profiles
 BEGIN SELECT RAISE(ABORT,'simulate storage failure'); END;
 `);
    assert.throws(() => reader.initSqliteMemorySchema(db), /simulate storage failure/);
    assert.equal(row()?.profile_gen, '');
    db.exec('DROP TRIGGER interrupt_backfill; ALTER TABLE member_profiles DROP COLUMN profile_gen');
    reader.initSqliteMemorySchema(db);
    const updated = row();
    assert.equal(updated?.nickname, '旧昵称');
    assert.match(String(updated?.profile_gen), /^[0-9a-f]{16}$/);
    assert.deepEqual(schema(), fresh);
    reader.initSqliteMemorySchema(db);
    assert.deepEqual(row(), updated);
    assert.deepEqual(schema(), fresh);
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
    return fresh;
  } finally {
    db.close();
  }
}
