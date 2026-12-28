import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

type MemoryModule = typeof import('../src/core/memory-sqlite.js');
const root = fs.mkdtempSync(path.resolve('.memory-roundtrip-'));
const profile = {
  scope: 'group:200001',
  groupId: '200001',
  userId: '300001',
  nickname: '小筑',
  isSelf: false,
  isDirectToBot: true,
};
const t = 1750000000000;
const fact = {
  scope: 'private:300001',
  ownerUid: '300001',
  source: 'agent',
  factKey: 'interest.photography',
  importance: 5,
};
function scenario(writer: MemoryModule, reader: MemoryModule) {
  const stateDir = fs.mkdtempSync(path.join(root, 'case-'));
  const opts = {
    stateDir,
    getOwnerQq: () => '300001',
    log: (s: string) => {
      if (s.includes('失败')) throw Error(s);
    },
  };
  const api = writer.createSqliteMemoryEngine(opts);
  const results: unknown[] = [];
  try {
    const {
      recordEvent,
      addFact,
      setAffectionConfig,
      getAffectionConfig,
      archiveFact,
      restoreFact,
      updateFact,
    } = api;
    for (const [index, enabled] of [true, false, true].entries()) {
      const config = setAffectionConfig({ enabled, passiveWarmupCap: 20 });
      assert.equal(config.enabled, enabled);
      config.enabled = !enabled;
      assert.equal(getAffectionConfig().enabled, enabled);
      recordEvent({ ...profile, ts: t + 86400000 * index, text: '周末去爬山拍摄风景' + index });
    }
    const a = addFact({ ...fact, content: '喜欢去山里拍摄日落', nowMs: t + 1 });
    const b = addFact({ ...fact, content: '最喜欢在河边记录鸟类的飞行姿态', nowMs: t + 2 });
    assert(a.ok && b.ok && a.id !== b.id);
    assert.deepEqual(b.supersededIds, [a.id]);
    results.push(
      a,
      b,
      archiveFact(b.id, t + 3),
      restoreFact(b.id, t + 4),
      updateFact({ id: b.id, content: '最喜欢在公园拍飞鸟', nowMs: t + 5 }),
    );
    assert(results[2] && results[3] && (results[4] as ReturnType<typeof updateFact>).ok);
    const rejected = addFact({
      ...fact,
      kind: 'habit',
      category: '候选习惯',
      content: '每次喝茶都会望向窗外',
      nowMs: t + 6,
    });
    assert.equal(rejected.ok, false);
    results.push(rejected);
  } finally {
    api.close();
  }
  api.close();
  assert.deepEqual(api.addFact(fact), { ok: false, reason: 'closed' });
  assert.equal(api.archiveFact(1), false);
  api.recordEvent({ ...profile, ts: t + 999999999, text: '关闭之后不应写入' });
  const reopened = reader.createSqliteMemoryEngine(opts);
  try {
    assert.equal(reopened.getSchemaVersion(), 3);
    results.push(reopened.restoreFact(1, t + 7));
    reopened.recordEvent({ ...profile, ts: t + 86400000 * 3, text: '今天去了河边散步' });
  } finally {
    reopened.close();
  }
  const db = new DatabaseSync(api.dbPath, { readOnly: true });
  try {
    const rows = (sql: string) => db.prepare(sql).all();
    const facts = rows(
      'select id,scope,owner_uid,content,fact_key,archived,superseded_by,no_inject from memory_facts order by id',
    );
    const profiles = rows(
      'select group_id,user_id,affinity,streak_days,interaction_count from member_profiles order by group_id,user_id',
    );
    const events = rows('select * from raw_events order by rowid');
    assert.equal(events.length, 4);
    assert.equal(facts.length, 2);
    assert(profiles.length > 0);
    return { results, profiles, facts, events, keys: Object.keys(api) };
  } finally {
    db.close();
  }
}

try {
  const archive = path.join(root, 'reference.tar');
  execFileSync('git', [
    '-C',
    '../agyhakimipara',
    'archive',
    '--format=tar',
    '--output=' + archive,
    commit,
    'src',
    'package.json',
  ]);
  execFileSync('tar', ['-xf', archive, '-C', root]);
  const old: MemoryModule = await import(pathToFileURL(path.join(root, 'src/memory-sqlite.js')).href);
  const current: MemoryModule = await import(
    pathToFileURL(path.resolve('.runtime-ts/src/memory-sqlite.js')).href
  );
  const baseline = scenario(old, old);
  for (const [key, a, b] of [
    ['4→5', old, current],
    ['5→4', current, old],
    ['5→5', current, current],
  ] as const) {
    const value = scenario(a, b);
    assert.deepEqual(value, baseline);
    console.log(
      key,
      'matched',
      value.keys.length,
      'public properties',
      value.events.length,
      'events',
      value.facts.length,
      'facts',
      value.profiles.length,
      'profiles',
    );
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}
