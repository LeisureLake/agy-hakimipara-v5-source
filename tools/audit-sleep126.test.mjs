import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

async function fixture(t) {
  const stateDir = await mkdtemp(join(tmpdir(), 'sleep126-'));
  const mem = createSqliteMemoryEngine({ stateDir, log() {} });
  const db = new DatabaseSync(join(stateDir, 'memory-v2.sqlite'));
  t.after(async () => {
    db.close();
    mem.close();
    await rm(stateDir, { recursive: true, force: true, maxRetries: 4 });
  });
  const insert = db.prepare('INSERT INTO raw_events(scope,user_id,text,created_at) VALUES(?,?,?,?)');
  let nowMs = Date.now();
  const add = (scope, count) => Array.from({ length: count }, (_, i) =>
    Number(insert.run(scope, '12345', '合成消息' + i, nowMs).lastInsertRowid));
  async function pass(maxTotalBatches, maxBatchesPerScope) {
    const batches = [];
    const result = await mem.runSleepConsolidationAsync({
      nowMs: ++nowMs, maxScopes: 2, batchSize: 15, maxTotalBatches, maxBatchesPerScope,
      llmConsolidate: async ({ scope, events }) => {
        batches.push([scope, events.map(e => e.id)]);
        return { facts: [] };
      },
    });
    assert.equal(result.dlqEnqueued, 0);
    assert.equal(result.watermarkBatchesAdvanced, batches.length);
    return batches;
  }
  return { add, pass, mem, db };
}

test('#390 QQ aliases retain independent cursors for group and private sleep batches', async t => {
  const { add, pass } = await fixture(t);
  for (const key of ['group:42', 'private:42']) {
    const older = add(key, 5);
    const newer = add('qq:' + key, 4);
    assert.deepEqual(await pass(2), [['qq:' + key, newer], [key, older]]);
    assert.deepEqual(await pass(2), []);
  }
});

test('#390 a one-call budget rotates instead of always serving the smallest pending scope', async t => {
  const { add, pass } = await fixture(t);
  const large = 'qq:group:90001';
  const small = 'qq:group:90002';
  const backlog = add(large, 50);
  const first = add(small, 4);
  assert.deepEqual(await pass(1), [[large, backlog.slice(0, 15)]]);
  assert.deepEqual(await pass(1), [[small, first]]);
  const more = add(small, 4);
  assert.deepEqual(await pass(1), [[large, backlog.slice(15, 30)]]);
  assert.deepEqual(await pass(1), [[small, more]]);
});

test('#390 a fixed per-scope cap cannot consume a second scope’s reserved call', async t => {
  const { add, pass } = await fixture(t);
  const a = 'qq:group:90001';
  const b = 'qq:group:90002';
  const first = add(a, 31);
  const second = add(b, 32);
  assert.deepEqual(await pass(2, 4), [[a, first.slice(0, 15)], [b, second.slice(0, 15)]]);
});

test('#390 a late nightly completion cannot overwrite a newer watermark or queue already processed data',async t=>{
  const {add,mem,db}=await fixture(t);
  const scope='qq:group:45';
  for (const reject of [false,true]) {
    const ids=add(scope,6);
    const result=await mem.runSleepConsolidationAsync({llmConsolidate:async()=>{
      db.prepare('INSERT OR REPLACE INTO memory_watermarks(scope,last_event_id,last_event_ts,processed_batches,updated_at) VALUES(?,?,?,?,?)')
        .run(scope,ids.at(-1),Date.now(),1,Date.now());
      if(reject)throw Error('late');
      return {facts:[],summary:'obsolete'};
    }});
    assert.equal(result.watermarkBatchesAdvanced,0);
    assert.equal(result.dlqEnqueued,0);
    assert.equal(db.prepare('SELECT processed_batches AS n FROM memory_watermarks WHERE scope=?').get(scope).n,1);
  }
});
