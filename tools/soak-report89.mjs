import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export function summarize(text){
 const rows=text.trim().split(/\r?\n/).map(line=>JSON.parse(line));
 const header=rows.shift();
 assert.equal(header.event,'start');
 for(const n of [header.seconds,header.interval,header.samples])assert.ok(Number.isSafeInteger(n)&&n>0);
 const done=rows.at(-1)?.event==='complete'?rows.pop():null;
 const peaks={rssMiB:0,handles:0,timers:0,workers:0,pluginHosts:0,lagP95ms:0,lagP99ms:0,lagMaxMs:0,replyP95ms:0};
 let calls=0,slow=0,overflow=0,elapsedMs=0,gaps=0,overBudget=0,failures=0,maxSyncMs=0;
 const hotspots=new Map();
 for(const [i,row] of rows.entries()){
  assert.equal(row.event,'sample');assert.equal(row.seq,i+1);
  assert.ok(row.elapsedMs>elapsedMs&&Number.isFinite(row.elapsedMs));
  if(row.elapsedMs-elapsedMs>header.interval*1000+5000)gaps++;
  elapsedMs=row.elapsedMs;
  for(const field of Object.keys(peaks)){
   assert.ok(Number.isFinite(row[field])&&row[field]>=0);
   peaks[field]=Math.max(peaks[field],row[field]);
  }
  if(row.lagP95ms>20||row.lagP99ms>50||row.lagMaxMs>100)overBudget++;
  for(const n of [row.io.calls,row.io.slow,row.io.failures,row.io.overflow])assert.ok(Number.isSafeInteger(n)&&n>=0);
  calls+=row.io.calls;slow+=row.io.slow;overflow+=row.io.overflow;failures+=row.io.failures;
  maxSyncMs=Math.max(maxSyncMs,row.io.maxMs);
  for(const item of row.io.top){
   const key=item.source+' '+item.op;
   const stat=hotspots.get(key)??{count:0,totalMs:0,maxMs:0};
   stat.count+=item.count;stat.totalMs+=item.totalMs;stat.maxMs=Math.max(stat.maxMs,item.maxMs);
   hotspots.set(key,stat);
  }
 }
 if(done){
  assert.equal(done.samples,rows.length);
  assert.ok(done.elapsedMs>=elapsedMs&&elapsedMs>=header.seconds*1000);
 }
 return {complete:!!done,continuous72h:!header.idleOnly&&!!done&&elapsedMs>=259200000&&!gaps,
  started:header.at,last:rows.at(-1)?.at,elapsedMs,windows:rows.length,replies:header.idleOnly?0:rows.length*header.samples,
  gaps,overBudget,peaks,firstRssMiB:rows[0]?.rssMiB,lastRssMiB:rows.at(-1)?.rssMiB,
  calls,slow,failures,overflow,maxSyncMs,
  hotspots:Object.fromEntries([...hotspots].sort((a,b)=>b[1].totalMs-a[1].totalMs).slice(0,12))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const report=summarize(await readFile(process.argv[2],'utf8'));
 console.log(JSON.stringify(report,null,2));
 if(process.argv.includes('--require-72h')&&(!report.continuous72h||report.overBudget||report.overflow))process.exitCode=1;
}
