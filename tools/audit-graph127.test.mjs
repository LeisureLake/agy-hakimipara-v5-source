import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

async function fixture(t) {
  const stateDir = await mkdtemp(join(tmpdir(),'graph127-'));
  const file = join(stateDir,'memory-v2.sqlite');
  const mem = createSqliteMemoryEngine({stateDir,log(){}});
  const db = new DatabaseSync(file);
  t.after(async () => {
    db.close();
    mem.close();
    await rm(stateDir,{recursive:true,force:true,maxRetries:5});
  });
  const insert = db.prepare(`INSERT INTO memory_facts
    (scope,category,content,importance,hits,created_at,updated_at,visibility,archived)
    VALUES(?,?,?, ?,?,1,?,?,?)`);
  function add(scope,i,{portrait=false,visibility='public',archived=0,weight=i%5}={}) {
    return Number(insert.run(scope,portrait ? '群友画像':'技术','内容'+i,weight,i%7,i%97,visibility,archived).lastInsertRowid);
  }
  function facts(opts={}) {
    return mem.getStarMapGraph(opts).nodes.filter(x=>x.type==='fact');
  }
  return {db,add,facts};
}

// Reference ordering deliberately ranks every visible row, including ties and both QQ spellings.
function reference(db,opts={}) {
  const match = opts.groupId ? "scope IN ('group:42','qq:group:42')" :
    "scope <> 'global' AND scope NOT LIKE 'private:%' AND scope NOT LIKE '%:private:%' AND LOWER(scope) <> 'desktop:pet'";
  const rows = db.prepare(`WITH ordered AS (
    SELECT id, category='群友画像' AS p,
      ROW_NUMBER() OVER (PARTITION BY CASE WHEN scope LIKE 'group:%' THEN 'qq:'||scope ELSE scope END,
        category='群友画像' ORDER BY importance DESC,hits DESC,updated_at DESC,id DESC) AS turn
    FROM memory_facts WHERE archived=0 AND COALESCE(visibility,'public') <> 'dm' AND ${match}
  ) SELECT id,p FROM ordered ORDER BY turn,id DESC`).all();
  const people = rows.filter(x=>x.p);
  const other = rows.filter(x=>!x.p);
  const reserved = Math.min(Math.floor(65*(opts.groupId ? .35 : .25)),people.length);
  return [...other.slice(0,65-reserved),...people].slice(0,65).map(x=>'fact:'+x.id);
}

test('#389 indexed selection matches all-history ordering across aliases, sparse groups and tied ranks', async t=>{
  const {db,add,facts} = await fixture(t);
  db.exec('BEGIN');
  for(let i=0;i<6000;i++) {
    add(i%2 ? 'group:42' : 'qq:group:42',i%100,{portrait:i%3===0});
  }
  add('wechat:group:42',0);
  add('qq:group:99',0,{portrait:true});
  for(const scope of ['private:42','qq:private:42','wechat:private:42','desktop:pet']) add(scope,99);
  for(let i=0;i<200;i++) {
    add('qq:group:42',99,{visibility:'dm',weight:10});
    add('qq:group:42',99,{archived:1,weight:10});
  }
  db.exec('COMMIT');
  for (const opts of [{},{groupId:'42'}]) {
    assert.deepEqual(facts(opts).map(x=>x.id),reference(db,opts));
  }
  assert.equal(facts({groupId:'wechat:42'}).length,1);
});

test('#389 soft quota returns every spare slot to portraits and still sees an old tiny group', async t=>{
  const {db,add,facts}=await fixture(t);
  const rare = add('group:777',1,{portrait:true});
  for(let i=0;i<500;i++) add('qq:group:42',i,{portrait:true});
  assert.deepEqual(facts().map(x=>x.id),reference(db));
  assert.ok(facts().some(x=>x.id==='fact:'+rare));
  for(let i=0;i<180;i++) add('group:'+(1000+i),i,{portrait:true});
  assert.deepEqual(facts().map(x=>x.id),reference(db));
});

test('#389 global quota mixes hottest and newest without duplication or stale visibility', async t=>{
  const {db,add,facts}=await fixture(t);
  for(let i=0;i<100;i++) add('qq:group:42',i);
  for(let i=0;i<35;i++) add('global',i,{weight:5});
  const latest = Array.from({length:5},(_,i)=>add('global',90+i,{weight:1}));
  for(let i=0;i<40;i++) {
    const id = add('global',96,{weight:10});
    db.prepare("UPDATE memory_facts SET kind='llm_sleep', owner_uid='42', quote='私聊' WHERE id=?").run(id);
  }
  assert.ok(facts({scope:'private:42'}).every(x=>x.scope!=='global'));
  const global = ()=>facts().filter(x=>x.scope==='global');
  assert.equal(global().length,16);
  assert.deepEqual(global().slice(11).map(x=>x.id),latest.reverse().map(i=>'fact:'+i));
  db.prepare("UPDATE memory_facts SET visibility='dm' WHERE scope='global'").run();
  assert.equal(global().length,0);
});

test('#389 reopening a pre-index database backfills both indexes without rewriting facts', async t=>{
  const stateDir = await mkdtemp(join(tmpdir(),'graph127-upgrade-'));
  t.after(()=>rm(stateDir,{recursive:true,force:true,maxRetries:5}));
  const file = join(stateDir,'memory-v2.sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TABLE memory_facts(
      id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL,
      importance INTEGER NOT NULL, hits INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      INSERT INTO memory_facts VALUES(18,'group:42','fact','旧版测试',3,7,1,2)`);
  } finally { db.close(); }
  for (let i=0;i<2;i++) {
    const mem = createSqliteMemoryEngine({stateDir,log(){}});
    try {
      const row = mem.getStarMapGraph({groupId:'42'}).nodes.find(n=>n.id==='fact:18');
      assert.equal(row.content,'旧版测试');
      assert.equal(row.hits,7);
    } finally { mem.close(); }
  }
  const check = new DatabaseSync(file,{readOnly:true});
  try {
    assert.equal(check.prepare("SELECT count(*) n FROM sqlite_master WHERE type='index' AND name IN ('idx_facts_graph_rank','idx_facts_global_rank')").get().n,2);
    assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  } finally { check.close(); }
});
