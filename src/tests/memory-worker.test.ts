const runtimeRoot = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import * as intelligence from '../core/memory/memory-v3-intelligence.js';

test(
  'history worker gives identical ordering for SQLite JSON, BLOB, ties, cap and timeout',
  { timeout: 15000 },
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'history-worker-'));
    const file = join(root, 'history.db');
    const db = new DatabaseSync(file);
    try {
      db.exec(
        'CREATE TABLE vectors(id INTEGER PRIMARY KEY,stamp INTEGER,vector_json TEXT,vector_blob BLOB)',
      );
      const insert = db.prepare('INSERT INTO vectors VALUES(?,?,?,?)');
      insert.run(1, 10, '[3,4]', null);
      insert.run(2, 11, null, new Uint8Array(new Float32Array([4, 3]).buffer));
      insert.run(3, 12, '[4,3]', null);
      insert.run(4, 13, '[0,0]', null);
      insert.run(5, 14, 'invalid', null);
    } finally {
      db.close();
    }
    async function run(dir: string) {
      const worker = new Worker(resolve(dir, 'src/memory-history-worker.js'), { workerData: file });
      const query = async (limit: number, deadline = Date.now() + 10000) => {
        const done = once(worker, 'message');
        worker.postMessage({
          sql: 'SELECT * FROM vectors ORDER BY id',
          args: [],
          vector: [1, 0],
          deadline,
          limit,
        });
        return (await done)[0];
      };
      try {
        return [await query(2), await query(10), await query(10, 0)];
      } finally {
        await worker.terminate();
      }
    }
    const result = await run(runtimeRoot);
    assert.deepEqual(result, await run('compat'));
    assert.deepEqual(
      result[0].map((r: { id: number }) => r.id),
      [2, 3],
    );
    assert.equal(result[2], null);
  },
);

test('recall hint ignores private, foreign and joking facts in group conversations', async () => {
  const old: typeof intelligence = await import(
    pathToFileURL(resolve('compat/src/memory/memory-v3-intelligence.js')).href
  );
  const args = {
    currentScope: 'qq:group:100',
    nowMs: 1e12,
    facts: [
      { id: 1, content: '下周准备旅行', visibility: 'private' },
      { id: 2, content: '下周准备旅行', scope: 'qq:group:101' },
      { id: 3, content: '下周准备旅行，开玩笑' },
      { id: 4, content: '下周准备旅行', scope: 'qq:group:100' },
    ],
  };
  const result = intelligence.buildProactiveMemoryRecallHint(args);
  assert.equal(result?.factId, 4);
  assert.deepEqual(result, old.buildProactiveMemoryRecallHint(args));
});
