import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {createRoleAndPresetFileManager} from '../.runtime-ts/src/bridge/role-preset-files.js';
import {getRoles,postRolesCreate,postRolesDelete,postRolesRename} from '../.runtime-ts/src/v5/role-management.js';
import {buildCrossPetArtTarGzSync,installCrossPetArtPack,getCrossPetArtInstallDir} from '../.runtime-ts/src/pet-art-store.js';

import {createConfigSnapshotManager} from '../.runtime-ts/src/config-snapshots.js';
import {createConsoleOpsHubRoutes} from '../.runtime-ts/src/routes/console-ops-hub.js';
import {findReparsePointInPath} from '../.runtime-ts/src/self-updater.js';
test('snapshot HTTP list handles damaged and old records with no synchronous tree reads',async t=>{
 const root=scratch(t);
 const mgr=createConfigSnapshotManager({dataDir:root});
 const file=path.join(root,'config.json');
 for(let i=0;i<8;i++){
  fs.writeFileSync(file,JSON.stringify({v:i}));
  assert.ok(mgr.captureBeforeWrite(file));
 }
 fs.writeFileSync(path.join(mgr.snapDir,'snap-5-abc.json'),'damaged');
 const expected=mgr.listSnapshots();
 assert.equal(expected.length,5);
 const slang=path.join(root,'slang.json');
 fs.writeFileSync(slang,'{"sample":"definition"}');
 assert.deepEqual(mgr.exportMigrationBundle().slang,{sample:'definition'});
 fs.unlinkSync(slang);
 assert.equal(mgr.exportMigrationBundle().slang,undefined);
 const originalRead=fs.readFileSync;
 const fault=t.mock.method(fs,'readFileSync',(filename,...args)=>{
  if(filename===file)throw Object.assign(new Error('blocked'),{code:'EACCES'});
  return originalRead(filename,...args);
 });
 assert.throws(()=>mgr.exportMigrationBundle(),/不可读取/);
 fault.mock.restore();
 const handle=createConsoleOpsHubRoutes({ROOT:root,configSnapshots:mgr});
 const calls=[];
 for(const name of ['readdirSync','readFileSync','statSync','existsSync']){
  const original=fs[name];
  t.mock.method(fs,name,(file,...args)=>{
   if(String(file).startsWith(mgr.snapDir))calls.push(name);
   return original(file,...args);
  });
 }
 let answer;
 await handle({method:'GET',headers:{}},{},new URL('http://localhost/api/ops/config-snapshots'),{sendJson:v=>{answer=v}});
 assert.deepEqual(answer,{ok:true,snapshots:expected});
 assert.deepEqual(calls,[]);
});
test('package path checks identify absences and present destinations without probing the root twice',t=>{
 const root=scratch(t),child=path.join(root,'sub');
 const target={exists:true};
 const lstat=t.mock.method(fs,'lstatSync');
 assert.equal(findReparsePointInPath(root,child,target),null);
 assert.equal(target.exists,false);
 assert.ok(lstat.mock.calls.filter(c=>c.arguments[0]===root).length<=1);
 fs.mkdirSync(child);
 assert.equal(findReparsePointInPath(root,child,target),null);
 assert.equal(target.exists,true);
 assert.ok(findReparsePointInPath(root,path.dirname(root),target)?.blocked);
});
function scratch(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'io88-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));
 return dir;
}
function roles(t){
 const root=scratch(t);
 const ctx=createRoleAndPresetFileManager({rootDir:root,codeRoot:root,stateDir:root,atomicWriteText:fs.writeFileSync,sanitizeRoleName:String});
 ctx.ROLE_SNAPSHOTS_DIR=path.join(root,'history');
 let state={role:'A',mode:'v2',overrides:{first:'A',second:'B'}};
 ctx.readRoleState=()=>state;
 ctx.writeRoleState=(role,mode,overrides)=>{state={role,mode,overrides}};
 async function request(fn,body){
  let result;
  await fn({ctx,req:{headers:{}},log(){},readBody:async()=>body,sendJson(data,status=200){result={data,status}}});
  return result;
 }
 return {ctx,request};
}
test('preset lookup respects locked edits, performs no redundant existence check and supports retry',t=>{
 const {ctx}=roles(t);
 const file=ctx.catAgentsMdPath();
 const stat=fs.statSync;
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,'saved');
 const fault=t.mock.method(fs,'statSync',function(filePath,...args){
  if(filePath===file)throw Object.assign(new Error('locked'),{code:'EBUSY'});
  return stat(filePath,...args);
 });
 assert.throws(()=>ctx.readPresetPromptText('v2'),{code:'EBUSY'});
 fault.mock.restore();
 assert.equal(ctx.readPresetPromptText('v2').text,'saved');
 assert.equal(fs.readFileSync(ctx.backupPresetFile('v2'),'utf8'),'saved');
 fs.unlinkSync(file);
 assert.equal(ctx.backupPresetFile('v2'),null);
});
test('role directory response matches legacy with bounded concurrent reads and no synchronous walk',async t=>{
 const {ctx,request}=roles(t);
 for(let i=0;i<16;i++)ctx.writeRoleContent('card'+i, '---\nname: Example\navatar: missing.png\n---\nhello '+i);
 const expected=ctx.roleSummaries();
 const original=fs.promises.open;
 let inflight=0,peak=0;
 t.mock.method(fs.promises,'open',async(...args)=>{
  peak=Math.max(peak,++inflight);
  try{return await original(...args)}finally{inflight--}
 });
 const db=path.dirname(ctx.roleFilePath('card0'));
 const calls=[];
 for(const method of ['readFileSync','statSync','readdirSync']){
  const fallback=fs[method];
  t.mock.method(fs,method,(file,...rest)=>{
   if(typeof file==='string'&&file.startsWith(db))calls.push(method);
   return fallback(file,...rest);
  });
 }
 assert.deepEqual((await request(getRoles)).data.summaries,expected);
 assert.deepEqual(calls,[]);
 assert.ok(peak>0&&peak<=4);
});
test('role create publishes once, refuses concurrent writers, rename and delete follow overrides',async t=>{
 const {ctx,request}=roles(t);
 const results=await Promise.all(['one','two'].map(content=>request(postRolesCreate,{name:'A',content})));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
 assert.equal(ctx.readRoleContent('A'),results[0].status===200?'one\n':'two\n');
 ctx.writeRoleContent('B','other');
 assert.equal((await request(postRolesRename,{from:'A',to:'B'})).status,400);
 assert.equal(ctx.readRoleContent('B'),'other\n');
 assert.equal((await request(postRolesRename,{from:'A',to:'C'})).status,200);
 assert.deepEqual(ctx.readRoleState(),{role:'C',mode:'v2',overrides:{first:'C',second:'B'}});
 assert.equal((await request(postRolesDelete,{name:'C'})).status,200);
 assert.deepEqual(ctx.readRoleState().overrides,{second:'B'});
 assert.deepEqual(ctx.listRoles(),['B']);
});
test('competing external create is never replaced between staging and publication',async t=>{
 const {ctx,request}=roles(t);
 const target=ctx.roleFilePath('A');
 const link=fs.promises.link;
 t.mock.method(fs.promises,'link',async(from,to)=>{
  if(to===target)await fs.promises.writeFile(target,'external',{flag:'wx'});
  return link(from,to);
 });
 assert.equal((await request(postRolesCreate,{name:'A',content:'mine'})).status,400);
 assert.equal(fs.readFileSync(target,'utf8'),'external');
 assert.deepEqual(fs.readdirSync(path.dirname(target)),['A.md']);
});
test('external edit during deletion prevents stale snapshot from deleting new revision',async t=>{
 const {ctx,request}=roles(t);
 ctx.writeRoleContent('A','old');
 const rename=fs.promises.rename;
 t.mock.method(fs.promises,'rename',async(from,to)=>{
  await rename(from,to);
  if(from.startsWith(ctx.ROLE_SNAPSHOTS_DIR))fs.writeFileSync(ctx.roleFilePath('A'),'new');
 });
 assert.equal((await request(postRolesDelete,{name:'A'})).status,409);
 assert.equal(ctx.readRoleContent('A'),'new');
 assert.equal(ctx.readRoleState().overrides.first,'A');
});
test('pet publication rejects a competing installation, cancels before swap and releases ownership',async t=>{
 const stateDir=scratch(t);
 const input=path.join(stateDir,'input');
 fs.mkdirSync(input);
 const bytes=Buffer.concat([Buffer.from('RIFF'),Buffer.from([20,0,0,0]),Buffer.from('WEBPVP8 '),Buffer.alloc(12,17)]);
 for(const name of ['idle','compact','happy'])fs.writeFileSync(path.join(input,name+'.webp'),bytes);
 const pack=buildCrossPetArtTarGzSync(input);
 const opts={stateDir,repo:'example/offline',expectedSha256:pack.sha256,fetchImpl:async()=>new Response(pack.buffer)};
 await installCrossPetArtPack(opts);
 const dir=getCrossPetArtInstallDir(stateDir);
 fs.writeFileSync(path.join(dir,'idle.webp'),'previous');
 // Lose the private staging tree after validation; the real rename must fail and roll back.
 const lstat=fs.lstatSync;
 let moved=false;
 const failure=t.mock.method(fs,'lstatSync',(file,...args)=>{
  if(file===dir&&!moved){
   const parent=path.dirname(dir);
   const entry=fs.readdirSync(parent).find(f=>f.startsWith('.stage-crosspet-'));
   if(entry){
    fs.renameSync(path.join(parent,entry),path.join(stateDir,'detached'));
    moved=true;
   }
  }
  return lstat(file,...args);
 });
 await assert.rejects(installCrossPetArtPack(opts),{code:'ENOENT'});
 failure.mock.restore();
 assert.ok(moved);
 assert.equal(fs.readFileSync(path.join(dir,'idle.webp'),'utf8'),'previous');
 const ac=new AbortController();
 const competing=installCrossPetArtPack({...opts,signal:ac.signal,onProgress({phase}){if(phase==='unpack')ac.abort()}});
 const results=await Promise.allSettled([competing,installCrossPetArtPack(opts)]);
 assert.deepEqual(results.map(r=>r.status),['rejected','rejected']);
 assert.equal(results[0].reason.name,'AbortError');
 assert.equal(results[1].reason.code,'EBUSY');
 assert.equal(fs.readFileSync(path.join(dir,'idle.webp'),'utf8'),'previous');
 assert.deepEqual(fs.readdirSync(path.dirname(dir)),['crosspet-art']);
 await installCrossPetArtPack(opts);
 assert.deepEqual(fs.readFileSync(path.join(dir,'idle.webp')),bytes);
});
