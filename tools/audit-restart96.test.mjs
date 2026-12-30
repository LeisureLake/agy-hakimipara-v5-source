// Run node --test tools/audit-restart96.test.mjs. Uses only synthetic files in a new temporary directory.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {test} from 'node:test';
const root=path.resolve('.runtime-ts');
const [dir,phase]=process.argv.slice(2);
const load=rel=>import(pathToFileURL(path.resolve(root,'src',rel+'.js')).href);
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const original={unknown:42,security:{interceptNotify:true}};
const expected={unknown:42,security:{interceptNotify:false,interceptNotifyOwner:true,normalSessionPolicy:'permissive'}};
async function trial(){
 const file=path.join(dir,'config.json');
 const {atomicWriteJson}=await load('bridge/bootstrap-fs-and-lock');
 const {createSemanticAndRolloverRuntime}=await load('bridge/aux-runtime-wiring');
 const {postSecurity}=await load('v5/whitelist-settings');
 const state=path.join(dir,'state');
 createSemanticAndRolloverRuntime({ROOT:dir,STATE_DIR:state,getCfg:()=>({}),getApi:()=>({}),getIsAgyBackend:()=>false,log(){}});
 let response;
 const open=fs.promises.open.bind(fs.promises);
 const rename=fs.promises.rename.bind(fs.promises);
 fs.promises.open=async (target,...args)=>{
  const h=await open(target,...args);
  if(phase==='snapshot-flush'&&String(target).includes('.hakimi-swap-')){
   const sync=h.sync.bind(h);
   h.sync=async()=>{await sync();process.exit(71);};
  }
  return h;
 };
 fs.promises.rename=async (from,to)=>{
  if(to===file&&phase==='before-replace')process.exit(72);
  await rename(from,to);
  if(to===file&&phase==='after-replace')process.exit(73);
 };
 await postSecurity({ROOT:dir,cfg:{},readBody:async()=>({interceptNotify:false}),readConfigObject:read,
   atomicWriteJson,sendJson:r=>{response=r;},log(){}});
 assert.equal(response.ok,true);assert.deepEqual(read(file),expected);
}
if(dir) await trial();
else test('restart at each publication boundary preserves committed bytes and reclaims abandoned stages',t=>{
 const run=(dir,phase)=>spawnSync(process.execPath,[fileURLToPath(import.meta.url),dir,phase],{
  windowsHide:true,timeout:20000,encoding:'utf8',env:{...process.env,NODE_TEST_CONTEXT:undefined,HOME:dir,USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,QQ_CAT_DATA_DIR:dir}});
 for(const [stage,code] of [['snapshot-flush',71],['before-replace',72],['after-replace',73],['normal',0]]){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'snapshot95-restart-'));
  const file=path.join(tmp,'config.json');
  const snaps=path.join(tmp,'state','config-snapshots');
  const list=()=>fs.readdirSync(snaps).filter(n=>/^snap-.*\.json$/.test(n)).map(n=>read(path.join(snaps,n)).config);
  try{
   fs.writeFileSync(file,JSON.stringify(original));
   const first=run(tmp,stage);
   assert.equal(first.status,code,first.stderr);
   assert.deepEqual(read(file),code===71||code===72?original:expected);
   assert.deepEqual(list(),code===71?[]:[original]);
   const guard=[
     file+'.'+process.pid+'.0011223344556677.tmp',
     file+'.'+first.pid+'.invalid.tmp',
     path.join(snaps,'.hakimi-swap-f72e43be-bf77-4c20-8311-87e52dfb1cc0.tmp'),
     path.join(snaps,'.hakimi-swap-'+process.pid+'-f72e43be-bf77-4c20-8311-87e52dfb1cc0.tmp')
   ];
   for(const path of guard)fs.writeFileSync(path,'keep');
   const linked=file+'.'+first.pid+'.1234567812345678.tmp';
   fs.linkSync(guard[0],linked);
   guard.push(linked);
   const second=run(tmp,'retry');
   assert.equal(second.status,0,second.stderr);
   assert.deepEqual(read(file),expected);
   const versions=list();
   assert.ok(versions.some(s=>s.unknown===42&&s.security.interceptNotify===true));
   for(const path of guard)assert.equal(fs.readFileSync(path,'utf8'),'keep');
   const remains=fs.readdirSync(tmp,{recursive:true}).filter(s=>s.endsWith('.tmp')&&!guard.includes(path.join(tmp,s))).length;
   assert.equal(remains,0,stage);
   t.diagnostic(JSON.stringify({stage,exit:code,committed:code===73||code===0,restart:second.status,validBackups:versions.length,temporaryFiles:remains}));
  }finally{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});}
 }
});
