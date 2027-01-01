import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createEmbeddingSyncMethods} from '../.runtime-ts/src/memory/embedding-sync.js';
import {createRecallScope} from '../.runtime-ts/src/memory/recall-scope.js';
import {bindKnowledgeChecks} from '../.runtime-ts/src/v5/sleep-knowledge.js';

test('legacy embeddings without scope or SQLite functions never export automatic facts',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE memory_facts(id INTEGER PRIMARY KEY, content TEXT, archived INTEGER,
    importance INTEGER,updated_at INTEGER,kind TEXT,category TEXT);
    CREATE TABLE memory_embeddings(fact_id INTEGER PRIMARY KEY,model TEXT,dim INTEGER,
      vector_json TEXT,vector_blob BLOB,updated_at INTEGER);
    INSERT INTO memory_facts VALUES(1,'manual',0,1,1,'fact','normal'),(2,'restricted',0,2,1,'llm_sleep','知识卡片');`);
  const sync=createEmbeddingSyncMethods({db:{prepareCached:sql=>db.prepare(sql)}});
  for(const options of [{forceAll:true},{includeMismatched:true},{includeMismatched:false}]){
    db.exec('DELETE FROM memory_embeddings');
    const calls=[];
    const result=await sync.syncMissingEmbeddings({...options,modelName:'fixture',embedFn:text=>{
      calls.push(text);
      return [.25,.5];
    }});
    assert.deepEqual(calls,['manual']);
    assert.equal(result.embedded,1);
  }
});

test('only the registered database may evaluate auto cards, never a second bare connection',t=>{
  for(const bound of [true,false]){
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    if(bound)bindKnowledgeChecks(db);
    db.exec(`CREATE TABLE memory_facts(scope,kind,category,owner_uid,visibility,quote,hooks,event_date,fact_key,content);
      INSERT INTO memory_facts VALUES('global','llm_sleep','知识卡片','','public','','','','知识.缓存','缓存可以减少数据库的重复读取'),
      ('global','llm_sleep','知识卡片','','public','','','','知识.缓存','缓存备份里有私人住址'),
      ('global','fact','normal','','public','','','','','manual');`);
    const scope=createRecallScope({db,expandQqCompatibleScopes:s=>[s],findIdentityLink:()=>null});
    for(const privateMode of [false,true]){
      const plan=scope.buildOwnerInteropPlan(privateMode?'qq:private:8':'qq:group:7',privateMode);
      for(const predicate of Object.values(plan.knowledge)){
        const ids=db.prepare('SELECT f.rowid FROM memory_facts f WHERE '+predicate+' ORDER BY f.rowid').all().map(r=>r.rowid);
        assert.deepEqual(ids,bound&&!privateMode?[1,3]:[3]);
      }
    }
  }
});
