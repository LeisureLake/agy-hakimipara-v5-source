import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RUNTIME = fileURLToPath(new URL('../.runtime-ts/',import.meta.url));
const { queryGroupRecapStats } = await import(pathToFileURL(path.join(RUNTIME, 'src/v5/group-recap-stats.js')).href);

test('group-recap-stats: 严格单群只读聚合、member_profiles 兜底、零私聊与零跨群泄露', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recap-stats-'));
  try {
    const db = new DatabaseSync(path.join(dir, 'memory-v2.sqlite'));
    db.exec(`
      CREATE TABLE raw_events (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, group_id TEXT DEFAULT '', user_id TEXT DEFAULT '', nickname TEXT DEFAULT '', text TEXT NOT NULL, is_self INTEGER DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE TABLE memory_facts (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, kind TEXT DEFAULT 'fact', content TEXT NOT NULL, importance INTEGER DEFAULT 3, hits INTEGER DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, archived INTEGER DEFAULT 0, visibility TEXT DEFAULT 'public', no_inject INTEGER DEFAULT 0);
      CREATE TABLE member_profiles (group_id TEXT NOT NULL, user_id TEXT NOT NULL, nickname TEXT DEFAULT '', summary TEXT DEFAULT '', msg_count INTEGER DEFAULT 0, interaction_count INTEGER DEFAULT 0, dm_summary TEXT DEFAULT '');
    `);
    const t2026 = Date.UTC(2026, 5, 1, 12, 0, 0);
    db.prepare('INSERT INTO raw_events(scope,group_id,user_id,nickname,text,is_self,created_at) VALUES(?,?,?,?,?,?,?)').run('qq:group:10001', '10001', '90001', '老王', '冲冲冲', 0, t2026);
    db.prepare('INSERT INTO raw_events(scope,group_id,user_id,nickname,text,is_self,created_at) VALUES(?,?,?,?,?,?,?)').run('qq:group:20002', '20002', '90002', '他群人', 'SECRET_B', 0, t2026);
    db.prepare('INSERT INTO memory_facts(scope,content,importance,hits,created_at,updated_at,archived,visibility,no_inject) VALUES(?,?,?,?,?,?,?,?,?)').run('qq:group:10001', '群A公开名场面', 5, 8, t2026, t2026, 0, 'public', 0);
    db.prepare('INSERT INTO memory_facts(scope,content,importance,hits,created_at,updated_at,archived,visibility,no_inject) VALUES(?,?,?,?,?,?,?,?,?)').run('qq:group:10001', 'SECRET_DM_FACT', 5, 8, t2026, t2026, 0, 'dm', 0);
    db.prepare('INSERT INTO member_profiles(group_id,user_id,nickname,summary,msg_count,interaction_count,dm_summary) VALUES(?,?,?,?,?,?,?)').run('30003', '90003', '小美', '爱打麻将', 88, 12, 'SECRET_DM_SUMMARY');
    db.close();

    // 1. 私聊直接拒绝返回 null
    assert.equal(await queryGroupRecapStats(dir, 'qq:private:888'), null);

    // 2. 群A raw_events 精确统计，不含 dm 与群B
    const rA = await queryGroupRecapStats(dir, 'qq:group:10001', { startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) });
    assert.equal(rA.totalMessages, 1);
    assert.equal(rA.topMembers[0].name, '老王');
    assert.deepEqual(rA.highlights, ['群A公开名场面']);
    assert.ok(!JSON.stringify(rA).includes('SECRET'));

    // 3. 群C raw_events 为空时自动回退 member_profiles，且绝不泄露 dm_summary 或 user_id
    const rC = await queryGroupRecapStats(dir, 'qq:group:30003', { startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2027, 0, 1) });
    assert.equal(rC.fallbackProfileMode, true);
    assert.equal(rC.totalMessages, 88);
    assert.equal(rC.topMembers[0].name, '小美');
    assert.ok(!JSON.stringify(rC).includes('SECRET_DM_SUMMARY'));
    assert.ok(!JSON.stringify(rC).includes('90003'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
