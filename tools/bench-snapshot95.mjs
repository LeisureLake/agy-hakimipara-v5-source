// Synthetic data only. Run against a standalone build, optionally delaying snapshot flush by N ms.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const runtime=process.argv[2]||'.runtime-ts';
const load=name=>import(pathToFileURL(join(runtime,'src',name+'.js')).href);
const {atomicWriteJson,registerConfigSnapshotHook}=await load('bridge/bootstrap-fs-and-lock');
const {createConfigSnapshotManager}=await load('config-snapshots');
const {postSecurity}=await load('v5/whitelist-settings');
const now=()=>performance.now();
async function sample(mode,bytes,blocked){
 const root=fs.mkdtempSync(join(tmpdir(),'json94-')),file=join(root,'config.json');
 const data={unknown:'X'.repeat(bytes),security:{interceptNotify:true}};
 fs.writeFileSync(file,JSON.stringify(data));
 const snap=createConfigSnapshotManager({dataDir:root});
 const row={mode,bytes,blocked,renameCalls:0,inPlaceCalls:0};
 const restore=[];
 const elapsed=(key,start)=>{row[key]=(row[key]||0)+now()-start};
 function wrap(api,key,fn){const f=api[key];restore.push(()=>{api[key]=f});api[key]=fn(f.bind(api))}
 const hook=snap.captureBeforeWrite;
 registerConfigSnapshotHook(file,hook);
 const flushDelay=Number(process.argv[3]||0);
 row.flushDelay=flushDelay;
 row.asyncHook=Boolean(hook.async);
 wrap(fs,'fsyncSync',sync=>fd=>{
   if(flushDelay)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,flushDelay);
   return sync(fd);
 });
 wrap(fs.promises,'open',open=>async (...args)=>{
   const handle=await open(...args);
   if(String(args[0]).includes('.hakimi-swap-')){
     const sync=handle.sync.bind(handle);
     handle.sync=async()=>{
       if(flushDelay)await new Promise(resolve=>setTimeout(resolve,flushDelay));
       return sync();
     };
   }
   return handle;
 });
 wrap(JSON,'stringify',f=>(obj,...args)=>{const start=now();const v=f(obj,...args);if(obj?.security?.interceptNotify===false)elapsed('stringify',start);return v});
 for(const [api,suffix] of [[fs,'Sync'],[fs.promises,'']])for(const name of ['writeFile','rename','rm','unlink']){
   const key=name+suffix;
   wrap(api,key,f=>(target,...args)=>{
    if(target!==file && !String(target).startsWith(file+'.'))return f(target,...args);
    const start=now();
    const label=name==='writeFile'?(target===file?'inPlace':'temporary'):name;
    let pending=false;
    try{
     if(label==='rename')row.renameCalls++;
     if(label==='inPlace')row.inPlaceCalls++;
     if(blocked&&(label==='rename'||(label==='inPlace'&&row.inPlaceCalls<3)))throw Object.assign(new Error('busy'),{code:'EBUSY'});
     const result=f(target,...args);
     if(result?.finally){pending=true;return result.finally(()=>elapsed(label,start))}
     return result;
    }finally{if(!pending)elapsed(label,start)}
   })
 }
 wrap(globalThis,'setTimeout',fn=>(cb,ms,...args)=>{const start=now();return fn((...v)=>{elapsed('backoff',start);cb(...v)},ms,...args)});
 wrap(Atomics,'wait',f=>(...args)=>{const start=now();try{return f(...args)}finally{elapsed('backoff',start)}});
 const start=now(),ticks=[start],timer=setInterval(()=>ticks.push(now()),10);
 let reply;
 try{
   await postSecurity({ROOT:root,cfg:{},atomicWriteJson:mode==='sync'?(...args)=>atomicWriteJson(...args):atomicWriteJson,
    readConfigObject:file=>{const t=now();const v=JSON.parse(fs.readFileSync(file));elapsed('read',t);return v},
    readBody:async()=>({interceptNotify:false}),sendJson:r=>{reply=r},log:()=>{}});
   ticks.push(now());row.total=ticks.at(-1)-start;
 }finally{clearInterval(timer);registerConfigSnapshotHook('',null);restore.reverse().forEach(f=>f())}
 try{
  assert.equal(reply.ok,true);const actual=JSON.parse(fs.readFileSync(file));
  assert.equal(actual.security.interceptNotify,false);assert.equal(actual.unknown,data.unknown);
  assert.equal(fs.readdirSync(root).some(f=>f.endsWith('.tmp')),false);
  const files=fs.readdirSync(snap.snapDir);
  assert.equal(files.length,1);
  assert.deepEqual(JSON.parse(fs.readFileSync(join(snap.snapDir,files[0]))).config,data);
  row.committed=true;row.gaps=ticks.slice(1).map((v,i)=>v-ticks[i]);
  console.log(JSON.stringify(row,(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v))
 }finally{fs.rmSync(root,{recursive:true,force:true})}
}
for(const size of [16384,1048576]) for(const blocked of [false,true]) for(const mode of ['sync','async']) await sample(mode,size,blocked);
