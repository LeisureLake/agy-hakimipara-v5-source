import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as pause} from 'node:timers/promises';
import {createSqliteMemoryEngine} from '../.runtime-ts/src/memory-sqlite.js';
import {createUsageAndSystemRoutes} from '../.runtime-ts/src/routes/usage-and-system.js';

function temporary(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cold100-'));
 t.after(()=>fs.promises.rm(dir,{recursive:true,force:true,maxRetries:4}));
 return dir;
}

for(const age of [1,22,31,360])test('import keeps original active topic timestamp and weight before ordinary retention, age '+age, t=>{
 const stateDir=temporary(t);
 const lastMentionAt=Date.now()-age*86400000;
 const seed=new Map([['group:3001',{
  recentMessages:[{sender:'fixture',userId:'80001',plain:'prior record',time:lastMentionAt}],
  activeTopics:[{text:'组队去书店看科普书',lastMentionAt}]
 }]]);
 const engine=createSqliteMemoryEngine({stateDir});
 try{
  const result=engine.backfillFromSocialV2(seed);
  assert.equal(result.ranSleep,true);
  assert.equal(result.factsAdded,1);
  assert.equal(engine.getOverview({groupId:'3001'}).counts.l1,1);
  const db=new DatabaseSync(engine.dbPath,{readOnly:true});
  try{
   const row=db.prepare("SELECT importance,updated_at FROM memory_facts WHERE kind='topic' AND scope='group:3001'").get();
   assert.equal(row.updated_at,lastMentionAt);
   assert.equal(row.importance,3);
  }finally{db.close()}
  engine.backfillFromSocialV2(seed);
  assert.equal(engine.getOverview({groupId:'3001'}).counts.l1,1);
  const regular=engine.runSleepConsolidation();
  assert.equal(regular.prunedFacts,age>30?1:0);
  assert.equal(regular.decayedFacts,age>21?1:0);
 }finally{engine.close()}
});

test('update backup bounds file copies, completes before apply and holds busy through the final copy',async t=>{
 const ROOT=temporary(t);
 const roles=path.join(ROOT,'roles');
 fs.mkdirSync(roles);
 for(let i=0;i<12;i++)fs.writeFileSync(path.join(roles,i+'.md'),'prior-'+i);
 fs.writeFileSync(path.join(ROOT,'config.json'),'{}');
 const cp=fs.promises.copyFile;
 let running=0,peak=0,copied=0,applied=0;
 t.mock.method(fs.promises,'copyFile',async(src,dest,...args)=>{
  running++;peak=Math.max(peak,running);
  try{
   await pause(6);
   await cp(src,dest,...args);
   copied++;
  }finally{running--}
 });
 const routes=createUsageAndSystemRoutes({
  ROOT,CODE_ROOT:ROOT,getCfg:()=>({}),getInstalledPluginDir:()=>ROOT,
  log(){},appendActivity(){},readConfigObject:()=>({}),atomicWriteJson(){},
  performOnlineUpdate:async()=>{
   assert.equal(globalThis.__qqCatUpdateBusy,true);
   assert.equal(running,0);assert.equal(copied,13);
   const backups=path.join(ROOT,'state','update-backups');
   const published=fs.readdirSync(backups);
   assert.equal(published.length,1);assert.match(published[0],/^backup-/);
   for(let i=0;i<12;i++)assert.equal(fs.readFileSync(path.join(backups,published[0],'roles',i+'.md'),'utf8'),'prior-'+i);
   applied++;return {ok:true,current:{version:'fixture',shortSha:'fixture'}};
  }
 });
 const call=async()=>{
  let reply;
  await routes({method:'POST',headers:{}},{},new URL('http://localhost/api/system/update-apply'),{
    readBody:async()=>({async:true,restart:false,channel:'beta'}),
    sendJson:(body,status=200)=>{reply={body,status}}
  });
  return reply;
 };
 const start=performance.now();
 const reply=await call();
 assert.equal(reply.body.accepted,true);
 const duplicate=await call();
 assert.equal(duplicate.status,409);
 while(globalThis.__qqCatUpdateBusy&&performance.now()-start<5000)await pause(2);
 console.log('backup fixture elapsedMs',performance.now()-start,'peak',peak);
 assert.equal(globalThis.__qqCatUpdateBusy,false);
 assert.equal(applied,1);assert.ok(peak>1 && peak<=4);
});
test('disk full during backup prevents update and unlocks only after pending work settles',async t=>{
 const ROOT=temporary(t);
 const state=path.join(ROOT,'state');
 fs.mkdirSync(state);
 fs.writeFileSync(path.join(ROOT,'config.json'),'{}');
 fs.writeFileSync(path.join(state,'mode.json'),'{}');
 const cp=fs.promises.copyFile;
 let slowSettled=false,applied=0;
 const fault=t.mock.method(fs.promises,'copyFile',async(src,dest,...args)=>{
  if(path.basename(src)==='config.json')throw Object.assign(Error('private-marker'),{code:'ENOSPC'});
  if(path.basename(src)==='mode.json'){
   await pause(20);
   await cp(src,dest,...args);
   slowSettled=true;
   return;
  }
  return cp(src,dest,...args);
 });
 const routes=createUsageAndSystemRoutes({
  ROOT,CODE_ROOT:ROOT,getCfg:()=>({}),getInstalledPluginDir:()=>ROOT,
  log(){},appendActivity(){},readConfigObject:()=>({}),atomicWriteJson(){},
  performOnlineUpdate:async()=>{applied++;return {ok:true,current:{version:'fixture',shortSha:'fixture'}}}
 });
 const apply=async()=>{
  await routes({method:'POST',headers:{}},{},new URL('http://localhost/api/system/update-apply'),{
   readBody:async()=>({async:true,restart:false,channel:'beta'}),sendJson(){}
  });
  const start=performance.now();
  while(globalThis.__qqCatUpdateBusy&&performance.now()-start<5000)await pause(2);
  assert.equal(globalThis.__qqCatUpdateBusy,false);
 };
 await apply();
 assert.equal(slowSettled,true);
 assert.equal(applied,0);
 assert.equal(globalThis.__qqCatUpdateProgress.ok,false);
 assert.doesNotMatch(globalThis.__qqCatUpdateProgress.error,/private-marker/);
 assert.deepEqual(fs.readdirSync(path.join(state,'update-backups')),[]);
 fault.mock.restore();
 await apply();
 assert.equal(applied,1);
 assert.equal(globalThis.__qqCatUpdateProgress.ok,true);
});
