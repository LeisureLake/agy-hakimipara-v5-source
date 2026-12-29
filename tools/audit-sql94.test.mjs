import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSqliteMemoryEngine} from '../.runtime-ts/src/memory-sqlite.js';
import {recordWakeMessage} from '../.runtime-ts/src/bridge/v5-wake-inbox.js';

test('incoming messages wait asynchronously for WAL writes and retain event order and origin',async t=>{
  const stateDir=await mkdtemp(join(tmpdir(),'memory94-'));
  let role='original';
  const errors=[];
  const memory=createSqliteMemoryEngine({stateDir,getSelfAccount:()=> '33',getRoleName:()=>role,log:v=>errors.push(v)});
  const db=new DatabaseSync(memory.dbPath);
  t.after(async()=>{db.close();memory.close();await rm(stateDir,{recursive:true,force:true,maxRetries:3});});
  const scope='qq:group:88',st={unread:[],recentMessages:[]};
  const rows=()=>db.prepare('SELECT id FROM raw_events WHERE scope=? ORDER BY id').all(scope);
  function receive(seq){
    let barrier;
    const text='会议安排 '+seq;
    const msg={seq,time:Date.now(),messageId:String(seq),text,plain:text};
    assert.equal(recordWakeMessage({checkOwnerChat:()=>false,getCurrentMode:()=>'reserved2',cfg:{},
      saveSocialV2State:()=>{},sqliteMemory:memory},()=>({}),()=>{},text,
      {key:scope,st,msg,plainContent:text,textContent:text,recentLimit:20,unreadLimit:20,safeMedia:[],
       sender:'synthetic',userId:'44',quoteTargetIsSelf:false,habitEvidence:true,waitForMemory:p=>{barrier=p;}}),msg);
    assert.ok(barrier instanceof Promise);
    return barrier;
  }
  const timeout=memory.getSqlitePragmaSnapshot().busyTimeoutMs;
  db.exec('BEGIN IMMEDIATE');
  const calls=[receive(1),receive(2)];
  assert.equal(rows().length,0);
  assert.equal(memory.getSqlitePragmaSnapshot().busyTimeoutMs,timeout);
  const timer=setTimeout(()=>db.exec('ROLLBACK'),230);
  try{await Promise.all(calls);}finally{clearTimeout(timer);}
  assert.equal(rows().length,2);
  assert.equal(db.prepare("SELECT count(*) AS n FROM group_memory_origins WHERE kind='event'").get().n,2);
  assert.equal(memory.getSqlitePragmaSnapshot().busyTimeoutMs,timeout);
  db.exec('BEGIN IMMEDIATE');
  const pending=receive(3);
  role='other';
  db.exec('ROLLBACK');
  await pending;
  assert.equal(rows().length,2);
  assert.ok(errors.some(v=>v.includes('会话身份已变化')));
  await receive(4);
  assert.equal(rows().length,3);
});
