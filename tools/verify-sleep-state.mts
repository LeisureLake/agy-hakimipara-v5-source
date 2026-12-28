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
const root = fs.mkdtempSync(path.resolve('.sleep-roundtrip-'));
const profile = {
  scope: 'group:200001',
  groupId: '200001',
  userId: '300001',
  nickname: '小筑',
  isSelf: false,
  isDirectToBot: true,
};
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

  const baseline = await exercise(old, old);
  for (const [label, a, b] of [
    ['4→5', old, current],
    ['5→4', current, old],
    ['5→5', current, current],
  ] as const) {
    const result = await exercise(a, b);
    assert.deepEqual(result, baseline);
    console.log(
      label,
      'sleep transaction rollback, profile, failure and resumed watermarks matched reference',
    );
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

async function exercise(writer: MemoryModule, reader: MemoryModule) {
  const stateDir = fs.mkdtempSync(path.join(root, 'case-'));
  const start = Date.parse('2026-12-20T12:00:00+08:00');
  const options = { stateDir };
  const first = writer.createSqliteMemoryEngine(options);
  const batch = { batchSize: 16, maxBatchesPerScope: 1 };
  const llmConsolidate = async () => ({ summary: '小筑周末去山里拍飞鸟', facts: [] });
  let initial;
  try {
    for (let i = 0; i < 32; ++i) {
      first.recordEvent({
        ...profile,
        ts: start + i * 1000,
        text: '小筑上山拍摄飞鸟，记录第 ' + i + ' 个机位',
      });
    }
    initial = await first.runSleepConsolidationAsync({ ...batch, nowMs: start + 60000, llmConsolidate });
    assert.equal(first.getWatermark(profile.scope)?.lastEventId, 16);
  } finally {
    first.close();
  }
  const second = reader.createSqliteMemoryEngine(options);
  const db = new DatabaseSync(second.dbPath);
  try {
    const runs = () => db.prepare('SELECT * FROM sleep_runs ORDER BY id').all();
    const before = runs();
    // This earlier UPDATE must also be rolled back, not only the failing INSERT.
    const oldFact = second.addFact({
      scope: profile.scope,
      ownerUid: profile.userId,
      content: '每周在图书馆参加读书会',
      importance: 4,
      source: 'agent',
      nowMs: start - 24 * 86400000,
    });
    assert(oldFact.ok && oldFact.id);
    const factId = oldFact.id;
    const importance = () =>
      db.prepare('SELECT importance FROM memory_facts WHERE id = ?').get(factId)?.importance;
    assert.equal(importance(), 4);
    // Inject a failure after inserting the run to verify the entire transaction unwinds.
    db.exec(
      "CREATE TRIGGER test_abort AFTER INSERT ON sleep_runs BEGIN SELECT RAISE(ABORT,'synthetic abort'); END",
    );
    assert.throws(() => second.runSleepConsolidation({ nowMs: start + 70000 }), /synthetic abort/);
    db.exec('DROP TRIGGER test_abort');
    assert.deepEqual(runs(), before);
    assert.equal(importance(), 4);
    const failed = await second.runSleepConsolidationAsync({
      ...batch,
      nowMs: start + 80000,
      llmConsolidate: async () => {
        throw new Error('temporary unavailability');
      },
    });
    assert.equal(failed.dlqEnqueued, 1);
    assert.equal(importance(), 3);
    assert.equal(second.getWatermark(profile.scope)?.lastEventId, 16);
    const resumed = await second.runSleepConsolidationAsync({
      ...batch,
      nowMs: start + 90000,
      llmConsolidate,
    });
    assert.equal(second.getWatermark(profile.scope)?.lastEventId, 32);
    const member = await second.consolidateMemberAsync({ ...profile, nowMs: start + 100000, llmConsolidate });
    assert.equal(member.ok, true);
    const details = second.getMemberDetail(profile);
    assert.equal(details.ok, true);
    const profileRows = db
      .prepare(
        'select user_id,group_id,summary,aliases_json,tags_json,consolidated_at from member_profiles order by group_id,user_id',
      )
      .all();
    assert(profileRows.length);
    return { initial, failed, resumed, member, profileRows, runs: runs() };
  } finally {
    db.close();
    second.close();
  }
}
