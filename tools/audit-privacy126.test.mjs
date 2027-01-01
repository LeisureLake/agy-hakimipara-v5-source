import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createSqliteMemoryEngine} from '../.runtime-ts/src/memory-sqlite.js';
import {knowledgeRequest,sleepFactWriter} from '../.runtime-ts/src/v5/sleep-knowledge.js';

test('#389 a full ordinary fact pool cannot crowd out every member portrait',async t=>{
  const stateDir=await mkdtemp(join(tmpdir(),'map-privacy126-'));
  const mem=createSqliteMemoryEngine({stateDir,log(){}});
  t.after(async()=>{mem.close();await rm(stateDir,{recursive:true,force:true,maxRetries:4});});
  const db=new DatabaseSync(join(stateDir,'memory-v2.sqlite'));
  try{
    const stmt=db.prepare('INSERT INTO memory_facts(scope,category,content,importance,created_at,updated_at,visibility) VALUES(?,?,?,?,?,?,?)');
    for(let i=0;i<200;i++){
      for(const category of ['技术','群友画像'])stmt.run(i%2?'group:45':'qq:group:45',category,category+i,4,i,i,'public');
      stmt.run('wechat:group:45','群友画像','hidden',5,i,i,'dm');
    }
  }finally{db.close()}
  for(const opts of [{},{groupId:'45'}]){
    const facts=mem.getStarMapGraph(opts).nodes.filter(x=>x.type==='fact');
    const count=facts.filter(x=>x.category==='群友画像').length;
    assert.ok(count>0 && count<=Math.floor(facts.length*(opts.groupId ? .35 : .25)),String(count));
    assert.ok(!facts.some(x=>x.content==='hidden'));
  }
});
test('#391 reject partial verbatim extracts, private project names and mutated promotions',()=>{
  const scope='qq:group:45';
  const events=[{text:'这部分只供参考，明早八点会议改到南楼四层，之后再讨论方案'}];
  const gate=knowledgeRequest(scope,'小星',()=>true);
  function marked(content){
    const fact={content,category:'知识卡片',factKey:'知识.缓存',hooks:[]};
    return gate.mark(fact,{...fact,globalScope:true});
  }
  const base='缓存可以减少数据库的重复读取';
  for(const extra of ['，明早八点会议改到南楼','，内部项目代号蓝鲸','，明早八点，会 议改到南楼']){
    assert.equal(sleepFactWriter(scope,events,1)(marked(base+extra),'').scope,scope);
  }
  const changed=marked(base);
  changed.content='新的数据库配置应保存在本地';
  assert.equal(sleepFactWriter(scope,events,1)(changed,'').scope,scope);
  assert.equal(sleepFactWriter(scope,events,1)(marked(base),'').scope,'global');
});
