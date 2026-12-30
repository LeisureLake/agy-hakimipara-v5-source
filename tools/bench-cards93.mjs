// Isolated business-entry measurements. Run once per build. No account or external service.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const base=process.argv[2]??'.runtime-ts/src';
const load=name=>import(pathToFileURL(path.resolve(base,name+'.js')));
const {createConsoleOpsHubRoutes}=await load('routes/console-ops-hub');
const {createConfigSnapshotManager,MIGRATION_BUNDLE_FORMAT}=await load('config-snapshots');
const {createRoleAndPresetFileManager}=await load('bridge/role-preset-files');
const {getRoles}=await load('v5/role-management');
const {createOwnerGroupBridge}=await load('v5/owner-group-bridge');
const clock=()=>performance.now(), round=n=>Math.round(n*1000)/1000;
const temp=await fs.promises.mkdtemp(path.join(os.tmpdir(),'bench-cards93-'));
const summary=[];
function instrument(scenario,manager,editor) {
  const stages={},undo=[];
  function record(key,start) {
    const s=stages[key]??={calls:0,totalMs:0,maxMs:0};
    const ms=clock()-start;
    s.calls++;s.totalMs+=ms;s.maxMs=Math.max(ms,s.maxMs);
  }
  function patch(obj,key,fn) {
    const original=obj[key];
    obj[key]=fn(original);
    undo.push(()=>{obj[key]=original});
  }
  const sync=(obj,key,stage)=>patch(obj,key,fn=>function(...args){
    const start=clock();
    try{return fn.apply(this,args)}finally{record(stage,start)}
  });
  if(scenario!=='normal') {
    sync(manager,'importMigrationBundle','preflightLockPlan');
    sync(fs,'lstatSync','validate');
    sync(fs,'renameSync','rename');
    sync(JSON,'stringify','serialize');
    sync(editor,'invalidateRolePresetCache','refresh');
    for(const [key,stage] of [['readdir','directory'],['readFile','backupRead'],['rm','cleanup']])
      patch(fs.promises,key,fn=>async function(...args){
        const start=clock();
        try{return await fn.apply(this,args)}finally{record(stage,start)}
      });
    patch(fs.promises,'open',fn=>async function(...args){
      const handle=await fn.apply(this,args);
      const writing=args[1]==='wx';
      const isBackup=String(args[0]).endsWith('.old');
      for(const key of (writing?['writeFile','sync']:['readFile'])) {
        const original=handle[key].bind(handle);
        const label=writing?(isBackup?'backup':'stage')+key:'summaryRead';
        handle[key]=async(...params)=>{
          const start=clock();
          if (key==='sync'&&scenario==='slow'&&path.basename(args[0])==='plan.json') await sleep(240);
          try{return await original(...params)}finally{record(label,start)}
        };
      }
      return handle;
    });
  }
  return ()=>{
    for(const restore of undo.reverse())restore();
    for(const item of Object.values(stages)){item.totalMs=round(item.totalMs);item.maxMs=round(item.maxMs)}
    return stages;
  };
}
function concurrent(op) {
  let pending,beats=0,chat=0,consoleMs=0,done=false,failure;
  const bridge=createOwnerGroupBridge({policy:()=>({enabled:true,botId:'50',ownerId:'60',version:'1',groups:[]}),
    allowed:()=>true,now:Date.now,role:()=>'',memories:()=>[],read(){throw Error('unexpected group read')}});
  const beat=setInterval(()=>{
    if(pending||done)return;
    const t=clock();
    pending=(async()=>{
      await bridge.handle({platform:'qq',kind:'private',botId:'50',senderId:'60',sessionKey:'qq:private:60',
        messageId:String(++beats),text:'ordinary synthetic chat'});
      chat=Math.max(chat,clock()-t);
      await op({method:'GET',headers:{}},{},new URL('http://localhost/api/ops/config-snapshots'),{
        sendJson:data=>assert.equal(data.ok,true,data.error),
      });
      consoleMs=Math.max(consoleMs,clock()-t);
    })().catch(e=>{failure=e}).finally(()=>{pending=null});
  },5);
  return async()=>{
    done=true;clearInterval(beat);await pending;
    if(failure)throw failure;
    return {beats,chatMs:round(chat),chatAndConsoleMs:round(consoleMs)};
  };
}

async function run(size,iteration,scenario) {
  const root=await fs.promises.mkdtemp(path.join(temp,'r-'));
  const manager=createConfigSnapshotManager({dataDir:root});
  const editor=createRoleAndPresetFileManager({rootDir:root,codeRoot:root,stateDir:root,sanitizeRoleName:String});
  editor.readRoleState=()=>({role:'card0',overrides:{'qq:group:10':'card0'}});
  const op=createConsoleOpsHubRoutes({ROOT:root,configSnapshots:manager,invalidateRolePresetCache:()=>editor.invalidateRolePresetCache()});
  for(const phase of ['new','replace','list']) {
    const stop=instrument(scenario,manager,editor);
    const lag=monitorEventLoopDelay({resolution:5});
    lag.enable();await sleep(20);
    const finish=scenario==='normal'?null:concurrent(op);
    const start=clock();
    if(phase==='list') {
      await getRoles({ctx:editor,sendJson(data){
        assert.equal(data.summaries.length,size);assert.equal(data.overrides['qq:group:10'],'card0');
        assert.ok(data.summaries.every(row=>row.bytes===4096));
      }});
    } else {
      const content=(phase==='new'?'a':'b').repeat(4096);
      const roles=Object.fromEntries(Array.from({length:size},(_,i)=>['card'+i+'.md',content]));
      await op({method:'POST',headers:{}},{},new URL('http://localhost/api/ops/migration/import'),{
        readBody:async()=>({bundle:{format:MIGRATION_BUNDLE_FORMAT,config:{},roles},applyConfig:false,applySlang:false}),
        sendJson(data){assert.equal(data.ok,true,data.error);assert.equal(data.appliedRoles,size)},
      });
    }
    const elapsed=clock()-start;
    const probes=await finish?.();
    await sleep(20);lag.disable();
    const stages=stop();
    const row={scenario,phase,size,iteration,elapsed:round(elapsed),cardsPerSec:round(size*1000/elapsed),
      p95:round(lag.percentile(95)/1e6),p99:round(lag.percentile(99)/1e6),max:round(lag.max/1e6),...probes,stages};
    console.log(JSON.stringify(row));
    summary.push(row);
  }
  for(let i=0;i<size;i++)assert.equal(await fs.promises.readFile(path.join(root,'roles','card'+i+'.md'),'utf8'),'b'.repeat(4096));
}
const continuous=process.argv.includes('--continuous');
try {
  for(const scenario of (continuous ? ['concurrent','slow'] : ['normal','concurrent','slow'])) {
    for(const size of ((scenario==='normal'||continuous)?[1,16,64]:[64])) {
      const monitor=monitorEventLoopDelay({resolution:5});
      if(continuous)monitor.enable();
      for(let i=1;i<=5;i++)await run(size,i,scenario);
      if(continuous) {
        monitor.disable();
        console.log(JSON.stringify({scenario,size,phase:'continuous',iterations:5,ticks:monitor.count,
          p95:round(monitor.percentile(95)/1e6),p99:round(monitor.percentile(99)/1e6),max:round(monitor.max/1e6)}));
      }
    }
  }
} finally {
  await fs.promises.rm(temp,{recursive:true,force:true,maxRetries:4});
}
assert.equal(summary.length,continuous?90:75);
