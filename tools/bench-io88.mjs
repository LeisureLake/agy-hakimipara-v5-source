// Uninstrumented local admin requests; no live profile or remote services.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
const build=process.argv[2]??'.runtime-ts/src';
const load=mod=>import(pathToFileURL(path.resolve(build,mod+'.js')));
const {createConsoleOpsHubRoutes}=await load('routes/console-ops-hub');
const {createConfigSnapshotManager,MIGRATION_BUNDLE_FORMAT}=await load('config-snapshots');
const {createRoleAndPresetFileManager}=await load('bridge/role-preset-files');
const {getRoles}=await load('v5/role-management');
const percentile=(values,p)=>values.toSorted((a,b)=>a-b)[Math.ceil(values.length*p)-1];
const round=x=>Math.round(x*100)/100;
async function measure(fn){
 const monitor=monitorEventLoopDelay({resolution:5});
 monitor.enable();
 await sleep(20);
 const start=performance.now();
 await fn();
 const elapsed=performance.now()-start;
 await sleep(20);
 monitor.disable();
 return [elapsed,monitor.percentile(95)/1e6,monitor.percentile(99)/1e6,monitor.max/1e6];
}
async function run(root,size,iteration){
 const ctx={ROOT:root,configSnapshots:createConfigSnapshotManager({dataDir:root})};
 const op=createConsoleOpsHubRoutes(ctx);
 const editor=createRoleAndPresetFileManager({rootDir:root,codeRoot:root,stateDir:root,sanitizeRoleName:String});
 editor.readRoleState=()=>({});
 function importCards(content){
  const roles=Object.fromEntries(Array.from({length:size},(_,i)=>['card'+i+'.md',content]));
  return op({method:'POST',headers:{}},{},new URL('http://localhost/api/ops/migration/import'),{
   readBody:async()=>({bundle:{format:MIGRATION_BUNDLE_FORMAT,config:{},roles},applyConfig:false,applySlang:false}),
   sendJson(data){assert.equal(data.ok,true,data.error)}
  });
 }
 const list=async()=>{
  await getRoles({ctx:editor,sendJson(data){assert.equal(data.summaries.length,size)}});
 };
 const rows=[];
 for(const [phase,fn] of [['new',()=>importCards('a'.repeat(4096))],['replace',()=>importCards('b'.repeat(4096))],['list',list]]){
  const values=await measure(fn);
  rows.push({size,iteration,phase,values});
 }
 assert.equal(await fs.readFile(path.join(root,'roles','card0.md'),'utf8'),'b'.repeat(4096));
 return rows;
}
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bench-io88-'));
const all=[];
try{
 for(const count of [1,16,64])for(let iteration=0;iteration<5;iteration++){
  const root=await fs.mkdtemp(path.join(dir,'m-'));
  all.push(...await run(root,count,iteration));
 }
}finally{
 await fs.rm(dir,{recursive:true,force:true,maxRetries:4});
}
console.log('cards,phase,repeat,medianMs,worstP95Ms,worstP99Ms,maxGapMs');
for(const size of [1,16,64])for(const phase of ['new','replace','list']){
 const rows=all.filter(r=>r.size===size&&r.phase===phase);
 console.log([size,phase,rows.length,...[0,1,2,3].map(i=>round(percentile(rows.map(r=>r.values[i]),i?1:.5)))].join(','));
}
