import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {initSqliteMemorySchema} from '../.runtime-ts/src/memory/schema-and-migrations.js';

test('portable schema stays exact and indexed 5.0 facts remain writable from the pinned 4.9.10 reader',async t=>{
  const repo=process.env.HAKIMI_TEST_GIT_REPO||'../agyhakimipara';
  const code=execFileSync('git',['-C',repo,'show','8b8878eab1ced5b8e4d557e9f41afa59c7604b84:src/memory/schema-and-migrations.js']);
  const old=await import('data:text/javascript;base64,'+code.toString('base64'));
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const schema=()=>db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name').all();
  old.initSqliteMemorySchema(db);
  const original=schema();
  initSqliteMemorySchema(db);
  assert.deepEqual(schema(),original);
  initSqliteMemorySchema(db,undefined,{graphIndexes:true});
  const indexed=schema();
  const added=indexed.filter(x=>!original.some(y=>x.name===y.name));
  assert.deepEqual(added.map(x=>[x.type,x.name,x.tbl_name]),[
    ['index','idx_facts_global_rank','memory_facts'],['index','idx_facts_graph_rank','memory_facts']
  ]);
  assert.deepEqual(indexed.filter(x=>!added.includes(x)),original);
  old.initSqliteMemorySchema(db);
  assert.deepEqual(schema(),indexed);
  db.exec("INSERT INTO memory_facts(scope,content,importance,created_at,updated_at) VALUES('group:4','old',3,1,2)");
  db.exec("UPDATE memory_facts SET hits=7,content='updated' WHERE scope='group:4'");
  initSqliteMemorySchema(db,undefined,{graphIndexes:true});
  assert.equal(db.prepare("SELECT hits FROM memory_facts WHERE content='updated'").get().hits,7);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
});
