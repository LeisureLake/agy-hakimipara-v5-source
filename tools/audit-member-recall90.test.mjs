import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

async function fixture(t) {
  const stateDir = await mkdtemp(join(tmpdir(), 'recall90-'));
  const memory = createSqliteMemoryEngine({ stateDir, log() {} });
  const db = new DatabaseSync(memory.dbPath);
  t.after(async () => {
    db.close();
    memory.close();
    await rm(stateDir, { force: true, recursive: true });
  });
  const insert = db.prepare(
    'INSERT INTO member_profiles(group_id,user_id,nickname,aliases_json,summary,relation,updated_at,dm_summary,dm_nickname) VALUES(?,?,?,?,?,?,?,?,?)',
  );
  const add = (uid, name, alias, summary, at = 1, group = '90001', relation = '') =>
    insert.run(group, uid, name, JSON.stringify(alias), summary, relation, at, 'hidden DM', 'private tag');
  const prompt = (query, scope = 'qq:group:90001', speakerId = '70001') =>
    memory.buildPromptInjection({ scope, query, speakerId, precomputedFacts: [], recordTrace: false, maxChars: 1200 });
  const hints = (...args) => prompt(...args).split('\n').filter(line => line.startsWith('- [提及群友]'));
  return { db, add, prompt, hints };
}

test('#373 only the current group, no DM fields, speaker, numeric identity or other platform', async t => {
  const { add, hints, prompt, db } = await fixture(t);
  add('70001', '说话者', ['SBy'], 'self');
  add('70002', '摄影师', ['SBy', '70002', 'wxid_hidden'], '拍山水', 1, '90001', '群友');
  add('70002', '摄影师', ['SBy'], 'other group', 2, '90002');
  add('70002', '摄影师', ['SBy'], 'wechat only', 3, 'wechat:90001');
  add('70002', '摄影师', ['SBy'], 'private only', 4, 'private');
  assert.deepEqual(hints('找 sby'), ['- [提及群友] 摄影师 · 称呼:SBy · 关系:群友 · 拍山水']);
  assert.doesNotMatch(prompt('找摄影师'), /hidden DM|private tag|70002|wxid_hidden|other group|wechat only|private only/);
  assert.match(hints('找摄影师', 'wechat:group:90001').join(''), /wechat only/);
  for (const scope of ['private:70001', 'wechat:private:70001', 'desktop:pet', 'ext:bot~telegram:1:group:90001']) {
    assert.deepEqual(hints('找摄影师', scope), []);
  }
  assert.deepEqual(hints('presbyopia'), []);
  assert.deepEqual(hints('sby_1'), []);
  assert.deepEqual(hints('sby', 'group:90001', ''), []);
  db.exec("DELETE FROM member_profiles WHERE group_id='90001' AND user_id='70002'");
  assert.deepEqual(hints('sby'), []);
});

test('#373 longest match then recency, two results, bounded labels, no empty profiles', async t => {
  const { add, hints } = await fixture(t);
  add('71001', '小兰', ['兰', '兰花', 'blue', 'flower', 'extra'], '兰'.repeat(88), 4);
  add('71002', '小王', ['老王'], 'old', 2);
  add('71003', '小刘', ['大刘刘'], 'long', 1);
  add('71004', '小丽丽丽丽', [], '', 3);
  const rows = hints('小丽丽丽丽、老王、兰花、大刘刘', 'group:90001');
  assert.equal(rows.length, 2);
  assert.match(rows[0], /小刘/);
  assert.match(rows[1], /小兰.*兰{60}$/);
  assert.doesNotMatch(rows[1], /extra|兰{61}/);
  assert.deepEqual(hints('兰'), []);
});

test('#373 only 200 recent profiles, index supports bounded group scan', async t => {
  const { add, hints, db } = await fixture(t);
  add('71000', '过期别名', [], 'old', 1);
  for (let i = 0; i < 200; i++) add(String(72000 + i), '其他人', ['name'], 'other', i + 2);
  assert.deepEqual(hints('过期别名'), []);
  const source = await readFile(new URL('../.runtime-ts/src/memory/mentioned-members.js',import.meta.url),'utf8');
  const sql = source.match(/WITH recent AS MATERIALIZED[^`]+/)[0];
  const plan = db.prepare('EXPLAIN QUERY PLAN '+sql).all('90001','70001');
  assert.match(JSON.stringify(plan), /SEARCH member_profiles USING INDEX .*group_id=/);
  assert.match(JSON.stringify(plan), /SEARCH p USING INTEGER PRIMARY KEY/);
  assert.doesNotMatch(JSON.stringify(plan), /SCAN member_profiles/);
  assert.equal(db.prepare(sql).all('90001','70001').length,200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='idx_profiles_group_updated'").get().n,0);
});

test('#373 ASCII aliases containing punctuation or spaces respect word boundaries', async t => {
  const { add, hints } = await fixture(t);
  add('70002', '摄影师', ['a.b', 'sky blue', 'C++'], 'landscape');
  for (const name of ['a.b', 'sky blue', 'C++']) {
    assert.deepEqual(hints('x' + name), []);
    assert.deepEqual(hints(name + '_ext'), []);
    assert.match(hints('问问' + name + '吧').join(''), /landscape/);
  }
});
