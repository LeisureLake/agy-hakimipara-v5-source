import { DatabaseSync } from 'node:sqlite';
import { createEmbeddingSyncMethods } from '../core/memory/embedding-sync.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVectorRecall } from '../core/memory/vector-recall.js';

test('JSON and misaligned SQLite BLOB vectors stay equivalent, external commits invalidate the cache', () => {
  let version = 1;
  const storage = Buffer.alloc(9);
  storage.writeFloatLE(3, 1);
  storage.writeFloatLE(4, 5);
  const db = {
    prepareCached: () => ({
      get: () => ({ data_version: version }),
      all: () => [
        { fact_id: 1, vector_blob: storage.subarray(1), vector_json: null },
        { fact_id: 2, vector_blob: null, vector_json: '[3,4]' },
        { fact_id: 3, vector_blob: null, vector_json: '[0,0]' },
      ],
    }),
  };
  const v = createVectorRecall(db, () => false);
  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const first = v.loadFactVectors(rows);
  assert.equal(first.size, 2);
  assert.deepEqual(first.get(1), first.get(2));
  const query = v.normalizedVector([3, 4])!;
  assert.ok(Math.abs(v.scoreFact(first.get(1)?.vector, query) - 1) < 1e-6);
  storage.writeFloatLE(-3, 1);
  assert.deepEqual(v.loadFactVectors(rows.slice(0, 2)).get(1), first.get(1));
  version++;
  assert.notDeepEqual(v.loadFactVectors(rows).get(1), first.get(1));
});

test('concurrent embeddings coalesce, cleared requests cannot restore stale results', async () => {
  const v = createVectorRecall(
    { prepareCached: () => ({ get: () => ({ data_version: 1 }), all: () => [] }) },
    () => false,
  );
  const deferred = Promise.withResolvers<number[]>();
  const embed = () => deferred.promise;
  const key = v.queryKey(embed, 'test');
  const first = v.requestEmbedding(key, 'test', embed);
  assert.equal(v.requestEmbedding(key, 'test', embed), first);
  v.clear();
  await v.requestEmbedding(key, 'test', () => [2]);
  deferred.resolve([1]);
  await first;
  assert.deepEqual(v.getCachedQueryEmbedding(key), [2]);
});

test('embedding writes retain 4.9 JSON and BLOB, refuse stale text and invalidate exactly once', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE memory_facts(id INTEGER PRIMARY KEY, content TEXT, archived INTEGER, importance INTEGER, updated_at INTEGER,kind TEXT DEFAULT 'fact',category TEXT DEFAULT 'normal');
 CREATE TABLE memory_embeddings(fact_id INTEGER PRIMARY KEY, model TEXT, dim INTEGER, vector_json TEXT, vector_blob BLOB, updated_at INTEGER);
 INSERT INTO memory_facts(id,content,archived,importance,updated_at) VALUES(1,'before',0,1,1),(2,'keep',0,2,1),(3,'skip',1,1,1);`);
    const invalidated: number[] = [];
    const sync = createEmbeddingSyncMethods({
      db: {
        prepareCached<T>(sql: string) {
          const stmt = db.prepare(sql);
          type Arg = number | string | Uint8Array;
          return {
            get: (...args: Arg[]) => stmt.get(...args),
            run: (...args: Arg[]) => stmt.run(...args),
            all: (...args: Arg[]) => stmt.all(...args) as T[],
          };
        },
      },
      invalidateVector: (id) => invalidated.push(id),
    });
    const report = await sync.syncMissingEmbeddings({
      modelName: 'test',
      embedFn(text) {
        if (text === 'before') db.exec("UPDATE memory_facts SET content='after' WHERE id=1");
        return [0.25, 0.5];
      },
    });
    assert.equal(report.failed, 1);
    assert.equal(report.embedded, 1);
    assert.deepEqual(invalidated, [2]);
    const row = db.prepare('SELECT * FROM memory_embeddings').get()!;
    assert.equal(row.vector_json, '[0.25,0.5]');
    assert.deepEqual(row.vector_blob, new Uint8Array(new Float32Array([0.25, 0.5]).buffer));
    assert.equal(sync.getEmbeddingStats('other').mismatchedFacts, 1);
  } finally {
    db.close();
  }
});
