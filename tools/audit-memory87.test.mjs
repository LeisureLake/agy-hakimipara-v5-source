import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';
import { readGroupMemory } from '../.runtime-ts/src/v5/group-memory.js';
import { bindOwnerControl } from '../.runtime-ts/src/bridge/v5-owner-control-host.js';
import { approvedGroupMemories,approvedGroupSignal,ownerSettings } from '../.runtime-ts/src/v5/owner-control.js';

const key='qq:group:88';
async function fixture(t) {
  const root=await mkdtemp(path.join(os.tmpdir(),'group-memory-'));
  const h={root,role:'甲',bot:'33',reads:0,membership:true,enabled:true,grant:{id:'88',name:'项目群',
    mode:'both',recent:true,history:true,memory:true,send:true,replies:true,share:true}};
  t.after(async()=>{h.db?.close();await rm(root,{recursive:true,force:true,maxRetries:4});});
  h.open=(bound=true)=>{
    h.db?.close();
    h.db=createSqliteMemoryEngine({stateDir:root,...(bound?{getSelfAccount:()=>h.bot,getRoleName:()=>h.role}:{})});
  };
  h.open();
  let counter=0,reply='';
  const bot={getGroupList:async()=>[],getGroupMemberInfo:async(group_id,user_id)=>h.membership?{group_id,user_id}:null};
  const receive=bindOwnerControl({
    inboundRuntime:{STATE_DIR:root,getSelfUserId:()=>h.bot,getBot:()=>bot,
      getCfg:()=>({ownerQQ:'22',socialV2:{memoryV2:{enabled:h.enabled}}})},
    inboundKnowledge:{get sqliteMemory(){h.reads++;return h.db;}},
    inboundMessages:{isSessionAllowedInCurrentMode:()=>true,allowed:()=>true,isGroupMutedNow:()=>false},
    inboundRoles:{resolveSessionRole:()=>h.role,readRoleState:()=>({mode:'normal'})},
    inboundSocial:{getSocialV2:()=>({paused:false})},
    inboundDelivery:{sendToQQ:async(session,text,options)=>{
      assert.equal(session,'qq:private:22');
      if(options.checkCurrentTarget())reply=text;
      return {message_id:++counter};
    }},
  });
  h.ask=async(text,uid='22')=>{
    reply='';
    await receive('private',uid,{self_id:h.bot,user_id:uid,message_id:++counter,message:text},{liveOneBot:true});
    return reply;
  };
  h.enable=async(fields={})=>{
    const {policy}=await ownerSettings(root);
    await ownerSettings(root,{policy:{...policy,enabled:true,groups:[{...h.grant,...fields}]}});
  };
  h.add=(content,opts={})=>{
    const row=h.db.addFact({scope:key,content,...opts});
    assert.ok(row.ok, row.reason);
    return row.id;
  };
  await h.enable();
  return h;
}

test('D3 explicit owner query reaches real SQLite through live bridge, without historical/private markers', async t=>{
  const h=await fixture(t);
  h.open(false);
  h.add('旧档没有身份不能读取');
  h.open();
  h.add('联调正式安排在星期四晚上');
  h.add('其他群成员要去看海',{scope:'qq:group:99'});
  h.add('仅供本人阅读的信件',{visibility:'dm'});
  h.add('禁止注入的内部约定',{noInject:true});
  h.add('微信同号聚会信息',{scope:'wechat:group:88'});
  h.add('全局公共日程计划',{scope:'global'});
  h.add('私人家庭住所档案',{scope:'qq:private:22'});
  h.add('昨天以前的聚餐记录',{nowMs:Date.now()-48*3600000});
  h.role='乙';h.add('别的角色喜欢喝咖啡');h.role='甲';
  h.bot='55';h.add('另一个账号的预约单');h.bot='33';
  h.db.archiveFact(h.add('已经被归档的旧约定'));
  h.open();
  for(let i=0;i<10;i++)await h.ask('项目群今天很热闹');
  await h.ask('查项目群长期记忆','66');
  await h.ask('查项目群授权记忆');
  assert.equal(h.reads,0);
  const answer=await h.ask('查项目群长期记忆');
  assert.equal(h.reads,1);
  assert.match(answer,/星期四晚上/);
  assert.doesNotMatch(answer,/旧档|其他群|本人|禁止|微信|全局|私人|聚餐|角色|账号|归档/);
  assert.doesNotMatch(await readFile(path.join(h.root,'owner-control.json'),'utf8'),/星期四晚上/);
  h.membership=false;await h.ask('查项目群长期记忆');h.membership=true;
  h.enabled=false;await h.ask('查项目群长期记忆');h.enabled=true;
  await h.enable({memory:false});await h.ask('查项目群长期记忆');
  assert.equal(h.reads,1);
});

test('D3 scope changes cannot relabel old facts or merge new origins, edited rows lose provenance',async t=>{
  const h=await fixture(t);
  const id=h.add('公开话题预定周五散步');
  h.role='乙';assert.doesNotMatch(await h.ask('查项目群长期记忆'),/周五散步/);
  assert.notEqual(h.add('公开话题预定周五散步'),id);
  h.role='甲';h.db.updateFact({id,content:'修改后尚未核准的文本'});
  assert.doesNotMatch(await h.ask('查项目群长期记忆'),/未经|修改后/);
  const row=h.add('准备周一的发布流程');
  const other=new DatabaseSync(h.db.dbPath);
  try{other.prepare('UPDATE memory_facts SET topic_blocked=1 WHERE id=?').run(row);}finally{other.close();}
  assert.doesNotMatch(await h.ask('查项目群长期记忆'),/周一/);
});

test('approved group records are separate, scoped, cloned and disappear on revocation',async t=>{
  const h=await fixture(t);
  const show=()=>approvedGroupMemories(h.root,key,'33','甲');
  const proposal=await h.ask('记住，项目群周五八点开会，只在这个群生效');
  const code=proposal.match(/确认记忆\s+([a-f0-9]{16})/)[1];
  await h.ask('确认记忆 '+code);
  assert.match(show()[0].text,/周五八点/);
  show()[0].text='伪造';
  assert.match(show()[0].text,/周五八点/);
  for(const args of [['qq:group:99','33','甲'],['wechat:group:88','33','甲'],[key,'44','甲'],[key,'33','乙']]){
    assert.deepEqual(approvedGroupMemories(h.root,...args),[]);
  }
  assert.doesNotMatch(await h.ask('查项目群长期记忆'),/周五八点/);
  const prior=approvedGroupSignal(h.root);
  const expiry=Date.now()+60000;
  await h.enable({expiresAt:expiry});
  assert.equal(prior.aborted,true);
  assert.equal(show()[0].expiresAt,expiry);
  const signal=approvedGroupSignal(h.root);
  await h.enable({paused:true});
  assert.equal(signal.aborted,true);
  assert.deepEqual(show(),[]);
});

test('mixed episode reads use only retained attributable excerpts, no hidden or imported events',async t=>{
  const h=await fixture(t);
  const event=(text,habitEvidence=true)=>h.db.recordEvent({scope:key,userId:'44',groupId:'88',text,habitEvidence});
  event('周二项目组联调排期确认');
  h.bot='66';event('机器人乙新年拜访计划');h.bot='33';
  h.role='丙';event('角色丙的特别活动排练');h.role='甲';
  event('历史人工导入的未知资料',false);
  h.db.episodes.consolidate(Date.now());
  const result=await h.ask('查项目群长期记忆');
  assert.match(result,/周二项目组联调/);
  assert.doesNotMatch(result,/机器人乙|角色丙|未知资料/);
  const sql=new DatabaseSync(h.db.dbPath);
  try{
    sql.exec('UPDATE group_episodes SET hidden=1');
    assert.doesNotMatch(await h.ask('查项目群长期记忆'),/周二/);
    sql.exec('UPDATE group_episodes SET hidden=0;DELETE FROM raw_events');
    assert.doesNotMatch(await h.ask('查项目群长期记忆'),/周二/);
  }finally{sql.close();}
});

test('nightly consolidation verifies every human source in a mixed or stale batch',async t=>{
  const h=await fixture(t);
  const event=text=>h.db.recordEvent({scope:key,userId:'44',groupId:'88',text,habitEvidence:true});
  event('周五上午项目汇报');h.role='乙';event('其他角色的讨论记录');h.role='甲';
  const derived={kind:'llm_sleep',source:'sleep_llm'};
  h.add('周五上午全员项目汇报',{...derived,groupSourceIds:[1]});
  h.add('跨角色混合记录不能出现',{...derived,groupSourceIds:[1,2]});
  h.add('缺失事件来源的交通计划',{...derived,groupSourceIds:[1,3]});
  h.add('外部未验证的历史推断',derived);
  const result=await h.ask('查项目群长期记忆');
  assert.match(result,/周五上午全员/);
  assert.doesNotMatch(result,/跨角色|缺失事件|历史推断/);
});

test('explicit external memory key cannot expand into private, global or ambiguous scopes',async t=>{
  const h=await fixture(t);
  h.add('演示项目上线时间是周一',{scope:'group:88'});
  const q={groupId:'88',botId:'33',role:'甲',since:0,keyword:'演示',limit:10};
  assert.equal(readGroupMemory(h.db,q).length,1);
  for(const patch of [{role:'乙'},{botId:'02'},{groupId:'wechat:88'},{groupId:'88:other'},{limit:-1},{limit:21},{keyword:'%'}]){
    assert.deepEqual(readGroupMemory(h.db,{...q,...patch}),[]);
  }
});

test('old-shape SQL edits or replacement clear bindings; provenance failure rolls back entire insert',async t=>{
  const h=await fixture(t);
  const id=h.add('开放的实验室在周五下午');
  h.db.recordEvent({scope:key,userId:'44',groupId:'88',text:'周五下午开展发布会',habitEvidence:true});
  const sql=new DatabaseSync(h.db.dbPath);
  try {
    for(const name of ['raw_events','memory_facts']){
      assert.ok(!sql.prepare('PRAGMA table_info('+name+')').all().some(col=>col.name==='group_origin'));
    }
    assert.equal(sql.prepare('SELECT count(*) n FROM group_memory_origins').get().n,2);
    sql.prepare('INSERT OR REPLACE INTO memory_facts SELECT * FROM memory_facts WHERE id=?').run(id);
    sql.exec("UPDATE raw_events SET text='旧版写回的消息'");
    assert.equal(sql.prepare('SELECT count(*) n FROM group_memory_origins').get().n,0);
    assert.doesNotMatch(await h.ask('查项目群长期记忆'),/实验室/);
    sql.exec("CREATE TRIGGER reject_source BEFORE INSERT ON group_memory_origins BEGIN SELECT RAISE(ABORT,'synthetic fault'); END");
    assert.throws(()=>h.add('不应留下孤立的预订记录'),/synthetic fault/);
    assert.equal(sql.prepare('SELECT count(*) n FROM memory_facts').get().n,1);
    sql.exec('DROP TRIGGER reject_source');
    h.add('恢复后的下次会议地点是图书馆');
    assert.match(await h.ask('查项目群长期记忆'),/图书馆/);
    assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  } finally {sql.close();}
});
