// One synthetic controller and bridge at a time. Never point at a live installation.
import fs from 'node:fs';
import cp from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {syncBuiltinESMExports} from 'node:module';
import {isMainThread} from 'node:worker_threads';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const self=fileURLToPath(import.meta.url);
const mode=process.env.HAKIMI_LATENCY104;
function instrument(){
 const root=process.cwd();
 assert.equal(root,process.env.QQ_CAT_DATA_DIR);
 assert.equal(path.basename(root),'r0');
 assert.match(path.basename(path.dirname(root)),/^cat-lite86-/);
 const open=fs.promises.open;
 const stats={opened:0,peak:0,synced:0,old:0,delayed:0,closed:0};
 let active=0;
 fs.promises.open=async function(file,...args){
  const handle=await open.call(this,file,...args);
  if(typeof file!=='string'||!path.relative(root,file).startsWith('.hakimi-import-stage-'))return handle;
  const index=stats.opened++;
  stats.peak=Math.max(stats.peak,++active);
  if(file.endsWith('.old'))stats.old++;
  const {sync,close}=handle;
  handle.sync=async function(...params){
   const result=await sync.apply(this,params);
   stats.synced++;
   if(mode==='stalled'&&index%4===3){stats.delayed++;await pause(76)}
   return result;
  };
  handle.close=async function(...params){
   const result=await close.apply(this,params);
   stats.closed++;active--;
   return result;
  };
  return handle;
 };
 process.on('exit',()=>fs.writeFileSync(process.env.HAKIMI_LATENCY_REPORT104,JSON.stringify(stats),{flag:'wx'}));
}
function prepare(){
 const fork=cp.fork;
 cp.fork=function(module,args,opts){
  assert.equal(module,path.resolve('.runtime-ts/src/bridge.js'));
  const dir=opts.cwd;
  assert.equal(dir,opts.env.QQ_CAT_DATA_DIR);
  assert.match(path.basename(path.dirname(dir)),/^cat-lite86-/);
  assert.equal(path.basename(dir),'r0');
  fs.mkdirSync(path.join(dir,'roles'));
  for(let i=0;i<64;i++)fs.writeFileSync(path.join(dir,'roles','soak93-'+i+'.md'),('old'+i).padEnd(4096,'o'),{flag:'wx'});
  opts.execArgv.push('--import',import.meta.url);
  opts.env.HAKIMI_LATENCY104=mode;
  opts.env.HAKIMI_LATENCY_REPORT104=process.env.HAKIMI_LATENCY_REPORT104;
  return fork(module,args,opts);
 };
 syncBuiltinESMExports();
}

function run(cwd,scenario,n){
 const file=path.join(cwd,scenario+n+'.json');
 const result=cp.spawnSync(process.execPath,['--import','./tools/timeout103.mjs','--import',import.meta.url,'tools/bench-lite86.mjs'],{
  cwd,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,HOME:cwd,USERPROFILE:cwd,TMP:cwd,TEMP:cwd,
   HAKIMI_LATENCY104:scenario,HAKIMI_LATENCY_REPORT104:file,
   HAKIMI_SOAK89_SECONDS:'4',HAKIMI_SOAK89_INTERVAL:'4',HAKIMI_MIXED93:'1',LITE86_SAMPLES:'4',LITE86_ROUNDS:'1'}
 });
 if(result.error)throw result.error;
 const report=fs.readdirSync(cwd).find(f=>f.startsWith('timeout103-'+result.pid+'-'));
 assert.ok(report,'missing route diagnostics');
 const events=fs.readFileSync(path.join(cwd,report),'utf8').trim().split(/\r?\n/).filter(Boolean)
  .map(s=>JSON.parse(s)).filter(x=>x.ready);
 const rows=result.stdout.trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));
 const sample=rows.find(r=>r.event==='sample');
 const io=JSON.parse(fs.readFileSync(file));
 const row={scenario,n,exit:result.status,timeout:result.stderr.includes('TimeoutError'),roleMs:sample?.roleMs,
  consoleMs:sample?.consoleMs,lagMaxMs:sample?.lagMaxMs,io,events};
 console.log(JSON.stringify(row));
 assert.ok(io.old>0&&io.peak<=4&&io.synced>0);
 if(scenario==='stalled')assert.ok(io.delayed>0);
 if(result.status!==0){
  assert.ok(row.timeout&&events.some(e=>e.route==='import-roles'&&e.result!=='complete'),'unrelated test failure');
  process.exitCode=1;
 }else{
  assert.equal(rows.at(-1).event,'complete');
  assert.equal(sample?.roleCards,64);
  assert.equal(io.opened,io.synced);
  assert.equal(io.closed,io.synced);
 }
}

function main(){
 const source=path.resolve(process.argv[2]);
 assert.ok(fs.existsSync(path.join(source,'tools','bench-lite86.mjs')));
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'latency104-'));
 try{
  fs.cpSync(path.join(source,'.runtime-ts'),path.join(cwd,'.runtime-ts'),{recursive:true});
  fs.mkdirSync(path.join(cwd,'tools'));
  fs.mkdirSync(path.join(cwd,'docs'));
  for(const f of ['tools/bench-lite86.mjs','tools/soak93.mjs','tools/slow-io89.mjs','tools/timeout103.mjs','docs/architecture88-modules.csv']){
   fs.copyFileSync(path.join(source,f),path.join(cwd,f));
  }
  fs.writeFileSync(path.join(cwd,'.isolated91'),'');
  for(const scenario of ['control','stalled'])for(let n=1;n<=3;n++)run(cwd,scenario,n);
 }finally{fs.rmSync(cwd,{recursive:true,force:true,maxRetries:4})}
}
if(isMainThread){
 if(process.argv[1]===self)main();
 else if(path.basename(process.argv[1]??'')==='bench-lite86.mjs')prepare();
 else if(path.basename(process.argv[1]??'')==='bridge.js')instrument();
}
