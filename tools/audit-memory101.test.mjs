import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

function setup(t) {
  const stateDir = mkdtempSync(join(tmpdir(), 'memory-replay101-'));
  const logs = [];
  const flags = {role:'R', bot:'111', wechat:'ww', allow:true};
  const open = () => createSqliteMemoryEngine({
    stateDir, getRoleName:()=>flags.role, getSelfAccount:key=>key.startsWith('wechat:')?flags.wechat:flags.bot,
    replayPolicy:{enabled:()=>true,excluded:()=>false,allowed:()=>flags.allow}, log:v=>logs.push(v),
  });
  let engine=open();
  const dir=engine.dbPath+'.pending';
  const db=new DatabaseSync(engine.dbPath);
  t.after(()=>{db.close();engine.close();rmSync(stateDir,{recursive:true,force:true,maxRetries:5});});
  const send=(id,g='77',text='fixture '+id)=>engine.recordEventAsync({
    scope:'qq:group:'+g,groupId:g,userId:'8888',nickname:'Test',text,messageId:id,ts:Date.now(),
  });
  const rows=()=>db.prepare('SELECT scope,text FROM raw_events ORDER BY id').all().map(r=>[r.scope,r.text]);
  const restart=()=>{engine.close();engine=open();};
  const files=()=>readdirSync(dir).filter(n=>n.endsWith('.pending'));
  return {db,dir,send,logs,rows,restart,files,flags,get engine(){return engine;}};
}
async function until(predicate) {
  const end=performance.now()+4500;
  while(!predicate()&&performance.now()<end)await pause(20);
  assert.ok(predicate());
}
test('L0 replays a sustained lock without another message, preserves order, sender scope and timeout', async t=>{
  const f=setup(t);
  const initial=f.engine.getSqlitePragmaSnapshot().busyTimeoutMs;
  f.db.exec('BEGIN IMMEDIATE');
  const started=performance.now();
  const writes=Promise.all([f.send('1'),f.send('2'),f.send('1'),f.send('1','78')]);
  await pause(5550);
  assert.deepEqual(f.rows(),[]);
  assert.equal(f.files().length,3);
  f.db.exec('COMMIT');
  await writes;
  await until(()=>f.rows().length===3&&f.files().length===0);
  assert.deepEqual(f.rows(),[['qq:group:77','fixture 1'],['qq:group:77','fixture 2'],['qq:group:78','fixture 1']]);
  assert.equal(f.engine.getSqlitePragmaSnapshot().busyTimeoutMs,initial);
  t.diagnostic('total ms '+Math.round(performance.now()-started));
});
test('L0 normal and post-commit duplicate delivery survives reopening',async t=>{
  const f=setup(t);
  await f.send('1');await f.send('1');f.restart();await f.send('1');
  assert.equal(f.rows().length,1);
  await f.send('1','77','');assert.equal(f.rows().length,1);
});
test('L0 reopen before insert, replay after commit and a second reopen all settle exactly once',async t=>{
  const f=setup(t);
  f.db.exec('BEGIN IMMEDIATE');
  await f.send('1');
  const file=join(f.dir,f.files()[0]);
  const pending=readFileSync(file);
  f.db.exec('ROLLBACK');
  f.restart();
  await until(()=>f.rows().length===1&&f.files().length===0);
  for(let i=0;i<2;i++){
    writeFileSync(file,pending);
    f.restart();await until(()=>!f.files().length);
    assert.equal(f.rows().length,1);
  }
});
for(const change of ['role','bot','allow','delete']){
  test('L0 does not replay after '+change,async t=>{
    const f=setup(t);
    f.db.exec('BEGIN IMMEDIATE');
    await f.send('1');
    assert.equal(f.files().length,1);
    f.db.exec('ROLLBACK');
    if(change==='delete')f.engine.deleteProfile({groupId:'77',userId:'8888',cascade:true});
    else f.flags[change]=change==='allow'?false:'999';
    f.restart();
    await until(()=>!f.files().length);
    assert.deepEqual(f.rows(),[]);
  });
}
test('L0 malformed pending file is preserved and does not disclose message text',async t=>{
  const f=setup(t);mkdirSync(f.dir,{recursive:true});
  const file=join(f.dir,'broken.pending');
  writeFileSync(file,'private mark');
  f.restart();
  await pause(150);
  assert.equal(readFileSync(file,'utf8'),'private mark');
  assert.ok(f.logs.some(x=>x.includes('待补')));
  assert.ok(!f.logs.join('').includes('private mark'));
});

import fsPromises from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { recordWakeMessage } from '../.runtime-ts/src/bridge/v5-wake-inbox.js';

test('L0 wake intake skips disabled and protected sessions and recovers a short lock without waking twice',async t=>{
  const f=setup(t);
  const write=async (enabled,target=false)=>{
    let barrier;
    const event=recordWakeMessage({
      checkOwnerChat:()=>false,cfg:{socialV2:{memoryV2:{enabled}}},
      saveSocialV2State(){},sqliteMemory:f.engine,ownerContext:{isTargetKey:()=>target},
    },()=>({}),()=>{},'wake fixture',{
      st:{recentMessages:[],unread:[]},msg:{seq:1,messageId:'555',time:Date.now()},
      key:'qq:private:8888',plainContent:'wake fixture',textContent:'wake fixture',
      recentLimit:50,unreadLimit:50,safeMedia:[],sender:'private',userId:'8888',
      waitForMemory:task=>{barrier=task;},
    });
    assert.equal(event.messageId,'555');
    await barrier;
  };
  await write(false);await write(true,true);assert.deepEqual(f.rows(),[]);
  f.db.exec('BEGIN IMMEDIATE');
  await write(true);await write(true);
  assert.equal(f.files().length,1);
  await pause(120);f.db.exec('COMMIT');
  await until(()=>!f.files().length);
  assert.deepEqual(f.rows(),[['qq:private:8888','wake fixture']]);
});

test('L0 a staged event survives abrupt process exit before retry and two reopens',async t=>{
  const f=setup(t);
  const child=spawn(process.execPath,['--input-type=module','-e',`
    import {DatabaseSync} from 'node:sqlite';
    import {createSqliteMemoryEngine} from ${JSON.stringify(new URL('../.runtime-ts/src/memory-sqlite.js',import.meta.url).href)};
    import {dirname} from 'node:path';
    const engine=createSqliteMemoryEngine({stateDir:dirname(process.argv[1]),getSelfAccount:()=>'111',getRoleName:()=>'R'});
    const lock=new DatabaseSync(engine.dbPath);
    lock.exec('BEGIN IMMEDIATE');
    await engine.recordEventAsync({scope:'qq:group:77',groupId:'77',userId:'8888',messageId:'1',text:'fixture 1'});
    process.exit(55);
  `,f.engine.dbPath],{stdio:'ignore'});
  const [status]=await once(child,'exit');
  assert.equal(status,55);
  assert.equal(f.files().length,1);
  f.restart();
  await until(()=>f.rows().length===1&&!f.files().length);
  f.restart();await f.send('1');
  assert.deepEqual(f.rows(),[['qq:group:77','fixture 1']]);
});

for(const code of ['ENOSPC','EROFS']){
  test('L0 '+code+' during staging rejects acceptance and an existing durable write still recovers',async t=>{
    const f=setup(t);
    f.db.exec('BEGIN IMMEDIATE');
    await f.send('1');
    const write=fsPromises.writeFile;
    const fake=t.mock.method(fsPromises,'writeFile',async (name,...args)=>{
      if(String(name).startsWith(f.dir)) throw Object.assign(Error('sensitive fixture'),{code});
      return write(name,...args);
    });
    await assert.rejects(f.send('2'),/未持久化/);
    fake.mock.restore();
    assert.equal(readdirSync(f.dir).length,1);
    assert.equal(f.logs.some(l=>l.includes('sensitive fixture')),false);
    f.db.exec('COMMIT');
    await until(()=>!f.files().length);
    await f.send('2');
    assert.deepEqual(f.rows(),[['qq:group:77','fixture 1'],['qq:group:77','fixture 2']]);
  });
}

test('L0 queue cap rejects overflow without losing accepted rows',async t=>{
  const f=setup(t);
  const all=await Promise.allSettled(Array.from({length:1025},()=>f.send('1')));
  assert.equal(all.filter(r=>r.status==='rejected').length,1);
  assert.equal(f.rows().length,1);
});

test('L0 cold social-snapshot backfill neither duplicates staged history nor resurrects filtered messages',async t=>{
  const f=setup(t);
  const st={recentMessages:[],unread:[]};
  f.db.exec('BEGIN IMMEDIATE');
  for(const enabled of [false,true]){
    let barrier;
    const plain=enabled?'private accepted':'filtered';
    const message={seq:st.unread.length+1,userId:'8888',plain,messageId:String(enabled),time:Date.now()};
    recordWakeMessage({
      checkOwnerChat:()=>false,cfg:{socialV2:{memoryV2:{enabled}}},
      saveSocialV2State(){},sqliteMemory:f.engine,
    },()=>({}),()=>{},plain,{
      st,msg:message,key:'qq:private:8888',plainContent:plain,textContent:plain,recentLimit:50,
      unreadLimit:50,safeMedia:[],sender:'private',userId:'8888',
      waitForMemory:task=>{barrier=task;},
    });
    await barrier;
  }
  f.db.exec('COMMIT');
  f.restart();
  f.engine.backfillFromSocialV2({'qq:private:8888':JSON.parse(JSON.stringify(st))});
  await until(()=>!f.files().length);
  assert.deepEqual(f.rows(),[['qq:private:8888','private accepted']]);
});

test('L0 a disconnected WeChat account cannot stall the QQ queue on restart',async t=>{
  const f=setup(t);
  f.db.exec('BEGIN IMMEDIATE');
  await f.engine.recordEventAsync({scope:'wechat:private:8888',userId:'8888',messageId:'1',text:'WeChat'});
  await f.send('1');
  f.db.exec('COMMIT');
  f.flags.wechat='';
  f.restart();
  await until(()=>f.rows().length===1);
  assert.deepEqual(f.rows(),[['qq:group:77','fixture 1']]);
  f.flags.wechat='ww';
  await until(()=>f.rows().length===2&&!f.files().length);
  assert.equal(f.rows()[1][0],'wechat:private:8888');
});

test('L0 COMMIT with cleanup blocked keeps one receipt; retries survive a second reopen',async t=>{
  const f=setup(t);
  f.db.exec('BEGIN IMMEDIATE');
  await f.send('1');
  const remove=fsPromises.unlink;
  const fake=t.mock.method(fsPromises,'unlink',async name=>{
    if(String(name).startsWith(f.dir))throw Object.assign(Error('blocked'),{code:'EBUSY'});
    return remove(name);
  });
  f.db.exec('COMMIT');
  await until(()=>fake.mock.callCount()>0);
  assert.equal(f.rows().length,1);
  assert.equal(f.files().length,1);
  fake.mock.restore();
  f.restart();
  await until(()=>!f.files().length);
  f.restart();await f.send('1');
  assert.equal(f.rows().length,1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM raw_event_receipts').get().n,1);
});

test('L0 a write lock just over the legacy 5s busy timeout needs no new inbound message',async t=>{
  const f=setup(t);
  f.db.exec('BEGIN IMMEDIATE');
  const start=performance.now();
  await f.send('1');
  const accepted=performance.now()-start;
  assert.equal(f.files().length,1);
  await pause(5050);
  const release=performance.now();
  f.db.exec('ROLLBACK');
  await until(()=>f.files().length===0);
  assert.equal(f.rows().length,1);
  t.diagnostic('durable ms '+Math.round(accepted)+' recovery ms '+Math.round(performance.now()-release));
});

import { runArchive } from '../.runtime-ts/src/v5/backup-archive.js';
import { validArtifactPath } from './release-artifact.mjs';

test('L0 staged private content is excluded from portable backups and public artifacts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'memory-archive101-'));
  const root=join(dir,'data');
  const stateDir=join(root,'state');
  mkdirSync(stateDir,{recursive:true});
  writeFileSync(join(root,'config.json'),JSON.stringify({ownerQQ:'777'}));
  const engine=createSqliteMemoryEngine({stateDir});
  const db=new DatabaseSync(engine.dbPath);
  t.after(()=>{ db.close();engine.close();rmSync(dir,{recursive:true,force:true,maxRetries:5}); });
  db.exec('BEGIN IMMEDIATE');
  const text='only-in-pending-101';
  await engine.recordEventAsync({scope:'qq:private:777',userId:'777',messageId:'1',text});
  const pending=engine.dbPath+'.pending';
  const [name]=readdirSync(pending);
  assert.ok(readFileSync(join(pending,name),'utf8').includes(text));
  assert.equal(validArtifactPath('state/memory-v2.sqlite.pending/'+name),false);
  for(const categories of [undefined,['config','memory','raw']]){
    const [id]=(await runArchive(root,'create','',categories)).split(':');
    const stage=join(dir,id);
    for(const item of readdirSync(stage,{recursive:true,withFileTypes:true})){
      assert.equal(item.name.includes('pending'),false);
      if(item.isFile())assert.equal(readFileSync(join(item.parentPath,item.name)).includes(text),false);
    }
  }
  db.exec('ROLLBACK');
  await until(()=>readdirSync(pending).length===0);
});
