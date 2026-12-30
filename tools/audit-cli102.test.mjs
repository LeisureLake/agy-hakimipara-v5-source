import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {AgyApiClient} from '../.runtime-ts/src/agy-client.js';
import {createSessionsAndLiveRoutes} from '../.runtime-ts/src/routes/sessions-and-live.js';

test('live status: slow executable probe yields, no stale availability or synchronous retry',async t=>{
 const root=await fs.promises.mkdtemp(path.join(os.tmpdir(),'cli102-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:3}));
 const api=new AgyApiClient({homeDir:root,workspaceDir:root,stateFile:path.join(root,'state.json')});
 const file=path.join(root,'stub');
 api.binaryPath=file;
 await fs.promises.writeFile(file,'fixture');
 const before=api.getLiveStatus();
 assert.equal(before.binaryExists,true);
 const calls={sync:0,async:0};
 const stat=fs.statSync, asyncStat=fs.promises.stat;
 t.mock.method(fs,'statSync',function(p,...args){
  if(p===file){calls.sync++; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,135);}
  return stat(p,...args);
 });
 t.mock.method(fs.promises,'stat',async function(p,...args){
  if(p===file){calls.async++;await wait(135);}
  return asyncStat(p,...args);
 });
 const ctx={api,isAgyBackend:true,currentMode:'reserved2',state:{sessions:{}},cfg:{},log:()=>{},
  buildLiveSessionDisplayPayload:status=>({status,sessionNames:{}}),seedContactsCacheFromDisk(){},memContactsCache:{},getMemContactsCached:async()=>({}),ensureMissingGroupNames:async()=>{}};
 const routes=createSessionsAndLiveRoutes(ctx);
 const responses=[];
 async function status(){
  await routes({method:'GET',headers:{}},{},new URL('http://localhost/api/live/status'),{sendJson:r=>responses.push(r)});
  return responses.at(-1);
 }
 let beats=0;
 const timer=setInterval(()=>beats++,5);
 const start=performance.now();
 try{
  const result=await status();
  t.diagnostic(JSON.stringify({...calls,beats,elapsed:performance.now()-start}));
  assert.equal(calls.sync,0);
  assert.equal(calls.async,1);
  assert.ok(beats>=4);
  assert.equal(result.status.binaryExists,true);
 }finally{clearInterval(timer);}
 const online=await api.getLiveStatusAsync();
 assert.equal(online.backend,before.backend);
 assert.equal(online.binaryExists,true);
 await fs.promises.unlink(file);
 assert.equal((await api.getLiveStatusAsync()).binaryExists,false);
 await fs.promises.mkdir(file);
 assert.equal((await api.getLiveStatusAsync()).binaryExists,false);
 assert.equal(calls.sync,0);
 t.mock.restoreAll();
 assert.equal(api.getLiveStatus().binaryExists,false);
});
