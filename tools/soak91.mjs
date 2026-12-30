// Run only from an isolated candidate containing its own runtime, docs and tools.
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {summarize} from './soak-report89.mjs';
import {summarizeWork,summarizeRecovery} from './soak93.mjs';

export function aggregate(rows,withWork=false){
 const latest=rows.at(-1);
 const peak=k=>Math.max(...rows.map(r=>r[k]));
 const faults={};
 for(const r of rows)for(const [key,n] of Object.entries(r.io.faults??{}))faults[key]=(faults[key]??0)+n;
 return {...(withWork?summarizeWork(rows):{}),...(withWork&&rows.some(row=>row.recovery)?{recovery:summarizeRecovery(rows)}:{}),from:rows[0].seq,to:latest.seq,at:latest.at,windows:rows.length,
  rssMiB:peak('rssMiB'),heapMiB:peak('heapMiB'),handles:peak('handles'),workerThreads:peak('workers'),
  p95Peak:peak('lagP95ms'),p99Peak:peak('lagP99ms'),max:peak('lagMaxMs'),
  reconnects:rows.reduce((n,r)=>n+r.reconnects,0),faults,
  breaches:rows.filter(r=>r.lagP95ms>20||r.lagP99ms>50||r.lagMaxMs>100).map(r=>r.seq)};
}

function fingerprint(){
 const base='.runtime-ts/src';
 const hash=createHash('sha256');
 for(const name of fs.readdirSync(base,{recursive:true}).filter(n=>/\.m?js$/.test(n)).sort()){
  hash.update(name.replaceAll('\\','/')).update('\0').update(createHash('sha256').update(fs.readFileSync(path.join(base,name))).digest());
 }
 return hash.digest('hex');
}

async function observe(name,seconds,windows,build){
 assert.equal(fingerprint(),build);
 const file=name+'.jsonl';
 const child=spawn(process.execPath,['tools/bench-lite86.mjs'],{stdio:['ignore','pipe','inherit'],env:{
  ...process.env,HAKIMI_SOAK89_SECONDS:String(seconds),HAKIMI_SOAK89_INTERVAL:'60',
  HAKIMI_MIXED93:'1',HAKIMI_RECOVERY101:name==='idle'?'0':'1',LITE86_SAMPLES:'4',LITE86_ROUNDS:'1',HAKIMI_IDLE91:name==='idle'?'1':'0',HAKIMI_IO_PROFILE:'',
  HAKIMI_SOAK89_STOP:path.resolve('STOP')}});
 const done=once(child,'close');
 let buffer=[];
 for await(const line of createInterface({input:child.stdout})){
  const row=JSON.parse(line);
  fs.appendFileSync(file,line+'\n');
  if(row.event!=='sample')continue;
  if(name!=='idle')summarizeRecovery([row]);
  buffer.push(row);
  if(buffer.length===windows){
   fs.appendFileSync(name+'-intervals.jsonl',JSON.stringify(aggregate(buffer,name!=='idle'))+'\n');
   buffer=[];
  }
 }
 const [code]=await done;
 assert.equal(code,0);
 const log=fs.readFileSync(file,'utf8');
 const summary=summarize(log);
 if(name!=='idle'){
  const samples=log.trim().split(/\r?\n/).map(line=>JSON.parse(line)).filter(row=>row.event==='sample');
  summary.work=summarizeWork(samples);
  summary.recovery=summarizeRecovery(samples);
  assert.equal(summary.recovery.cycles,seconds/300);
 }
 fs.writeFileSync(name+'-report.json',JSON.stringify({build,...summary},null,2));
 assert.ok(summary.complete && !summary.gaps && !buffer.length);
 assert.equal(summary.windows,seconds/60);
 assert.equal(fingerprint(),build);
 return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert.ok(fs.existsSync('.isolated91')&&!fs.existsSync('.git')&&!fs.existsSync('idle.jsonl'));
 const build=fingerprint();
 fs.writeFileSync('build.json',JSON.stringify({build,pid:process.pid,started:new Date()}),{flag:'wx'});
 const idle=await observe('idle',600,5,build);
 const mixed=await observe('mixed',7200,10,build);
 const run=await observe('continuous',259200,5,build);
 assert.ok(run.continuous72h && [idle,mixed,run].every(s=>!s.overBudget&&!s.overflow));
}
