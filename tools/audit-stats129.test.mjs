import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { initSqliteMemorySchema } from '../.runtime-ts/src/memory/schema-and-migrations.js';
import { handleHostRecapCall, queryGroupRecapStats } from '../.runtime-ts/src/v5/group-recap-stats.js';

const group = 'qq:group:10001';
async function fixture(t, texts) {
  const dir = await mkdtemp(join(tmpdir(), 'recap129-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));
  const db = new DatabaseSync(join(dir, 'memory-v2.sqlite'));
  try {
    initSqliteMemorySchema(db);
    const insert = db.prepare('INSERT INTO raw_events(scope,group_id,nickname,text,created_at) VALUES(?,?,?,?,?)');
    for (const text of texts) insert.run(group, '10001', 'nick', text, Date.now());
  } finally {
    db.close();
  }
  const words = [
    { content: 'publicword', visibility: 'public' },
    { content: 'legacy' },
    { content: 'privateword', visibility: 'private' },
    { content: 'unknownword', visibility: 'other' },
    { content: 'ownerword', visibility: 'public', owner_uid: '44666' },
    { content: 'othergroup', visibility: 'public', scope: 'qq:group:20002' },
  ];
  await writeFile(join(dir, 'slang.json'), JSON.stringify(words.map(word => ({ status: 'confirmed', scope: group, ...word }))));
  return dir;
}

test('recap returns counts but no raw repeated secrets or unapproved hot words', async t => {
  const texts = ['privateword', 'unknownword', 'ownerword', 'othergroup', 'legacy', 'publicword'];
  const dir = await fixture(t, [...texts, ...texts, ...Array(4).fill('passcode123')]);
  const stats = await queryGroupRecapStats(dir, group);
  assert.deepEqual(stats.topMembers, [{ name: 'nick', count: 16 }]);
  assert.ok(stats.rankedMembers[0].badge);
  assert.deepEqual(stats.slangs, ['publicword', 'legacy']);
  assert.deepEqual(stats.topWords, [{ word: 'publicword', count: 2 }]);
  assert.equal(stats.awards.repeater.count, 4);
  assert.doesNotMatch(JSON.stringify(stats), /passcode|privateword|unknownword|ownerword|othergroup/);
  assert.equal(stats.hourlyDist.reduce((a,b) => a+b, 0), 16);
});

test('recap repeats only public confirmed terms and honors revocation on next request', async t => {
  const dir = await fixture(t, Array(3).fill('publicword'));
  const stats = await queryGroupRecapStats(dir, group);
  assert.deepEqual(stats.awards.repeater, { phrase: 'publicword', count: 3 });
  await writeFile(join(dir, 'slang.json'), '[]');
  const next = await queryGroupRecapStats(dir, group);
  assert.equal(next.awards.repeater.count, 3);
  assert.doesNotMatch(JSON.stringify(next), /publicword/);
});

test('worker deadline precedes host RPC timeout and frees the reader slot', async t => {
  const dir = await fixture(t, ['test']);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = Array.from({ length: 4 }, () => queryGroupRecapStats(dir, group));
  t.mock.timers.tick(1500);
  assert.deepEqual(await Promise.all(pending), [null, null, null, null]);
  t.mock.timers.reset();
  assert.equal((await queryGroupRecapStats(dir, group)).totalMessages, 1);
});

test('image RPC rejects wrong groups, forged payloads, lost leases and duplicates', async () => {
  const image = Buffer.from([137,80,78,71,13,10,26,10,...Array(32).fill(0)]).toString('base64');
  const lease = {id:7, key:'test-only'};
  const grants = new Map([[lease.id,{leasedGroupKey:group,recapLease:lease.key}]]);
  const sent = [];
  function send(overrides = {}) {
    return new Promise(resolve=>assert.equal(handleHostRecapCall({hostCallId:1,hostMethod:'sendGroupImage',
      params:{recapLease:lease,sessionKey:group,base64:image,...overrides}},undefined,grants,()=>true,resolve,
      key=>{sent.push(key);return true;}),true));
  }
  assert.equal(await send({sessionKey:'qq:group:10002'}),false);
  assert.equal(await send({base64:'A'.repeat(56)}),false);
  assert.equal(await send({recapLease:{id:7,key:'other'}}),false);
  assert.equal(await send(),true);
  assert.equal(await send(),false);
  grants.clear();
  assert.equal(await send(),false);
  assert.deepEqual(sent,[group]);
});
