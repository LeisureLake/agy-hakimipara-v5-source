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
const root = fs.mkdtempSync(path.resolve('.diary-roundtrip-'));

const t = 1750000000000;
const role = { roleName: '小蓝', scope: 'private:300001', userId: '300001' };
async function scenario(writer: MemoryModule, reader: MemoryModule) {
  const stateDir = fs.mkdtempSync(path.join(root, 'case-'));
  const options = { stateDir, getOwnerQq: () => role.userId };
  const api = writer.createSqliteMemoryEngine(options);
  const results: unknown[] = [];
  const content = '周末喜欢在公园拍飞鸟';
  const model = 'sample';
  try {
    const fact = api.addFact({
      scope: role.scope,
      ownerUid: role.userId,
      source: 'agent',
      factKey: 'interest.photo',
      importance: 5,
      content,
      nowMs: t,
    });
    assert(fact.ok);
    const emb = { factId: fact.id, model, vector: [0.223456789, 0.9], nowMs: t + 1 };
    assert.equal(api.upsertFactEmbedding({ ...emb, expectedContent: '过期文本' }), false);
    assert.equal(api.upsertFactEmbedding({ ...emb, expectedContent: content }), true);
    const bond = api.upsertRoleBond({
      ...role,
      sharedNickname: '老朋友',
      impression: '喜欢拍照',
      nowMs: t + 2,
    });
    assert(bond);
    const diary = api.addRoleDiaryEntry({ ...role, entry: '今天一起在湖边拍了飞鸟', nowMs: t + 3 });
    assert(diary);
    results.push(bond, diary, api.getEmbeddingStats(model));
  } finally {
    api.close();
  }
  const reopened = reader.createSqliteMemoryEngine(options);
  try {
    const list = reopened.listRoleDiaries({ roleName: role.roleName });
    assert.equal(list.length, 1);
    assert.deepEqual(reopened.listRoleDiaries({ roleName: '其他角色' }), []);
    const lines = reopened.buildRoleBondPromptLines({ ...role, isPrivate: true, query: '关系' });
    assert(lines.length);
    results.push(list, lines, reopened.getRoleBond(role), reopened.getEmbeddingStats(model));
    const sync = await reopened.syncMissingEmbeddings({
      modelName: 'new',
      includeMismatched: true,
      embedFn: async () => [0.1, 0.2, 0.3],
    });
    assert.equal(sync.embedded, 1);
    results.push(sync, reopened.getEmbeddingStats('new'));
    const id = list[0]!.id;
    results.push(reopened.deleteRoleDiaryEntry(id, { roleName: '其他角色' }));
    assert.equal(reopened.listRoleDiaries().length, 1);
    results.push(reopened.deleteRoleDiaryEntry(id, { roleName: role.roleName }));
    assert.deepEqual(reopened.listRoleDiaries(), []);
  } finally {
    reopened.close();
  }
  const db = new DatabaseSync(api.dbPath, { readOnly: true });
  try {
    return {
      results,
      vectors: db.prepare('select model,dim,vector_json,hex(vector_blob) from memory_embeddings').all(),
    };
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
  const baseline = await scenario(old, old);
  for (const [key, a, b] of [
    ['4→5', old, current],
    ['5→4', current, old],
    ['5→5', current, current],
  ] as const) {
    const value = await scenario(a, b);
    assert.deepEqual(value, baseline);

    console.log(key, 'matched diary isolation, prompt, deletion, stale vector rejection and model upgrade');
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}
