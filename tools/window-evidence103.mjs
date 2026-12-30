// Offline snapshots of isolated soak91 JSONL. No access to live services or measured processes.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

function table(name){
 const [header,...rows]=fs.readFileSync(new URL('../docs/'+name+'.csv',import.meta.url),'utf8').trimEnd().split(/\r?\n/);
 const keys=header.split(',');
 return rows.map(line=>{
  const values=line.split(',');
  assert.equal(values.length,keys.length);
  return Object.fromEntries(keys.map((k,i)=>[k,values[i]]));
 });
}
const ledger=new Map(table('io88-ledger').map(x=>[x.id,x]));
const index=new Map();
for(const {id,js,sha256} of table('io88-traces')){
 const key=sha256+' '+js.replace(/:\d+$/,'');
 if(!index.has(key))index.set(key,new Set());
 index.get(key).add(id);
}

// Same sorted path + binary digest scheme as soak91. Never resolve paths from log strings.
export function identify(root){
 const base=path.join(root,'.runtime-ts/src'),hash=createHash('sha256'),files=new Map();
 for(const name of fs.readdirSync(base,{recursive:true}).filter(n=>/\.m?js$/.test(n)).sort()){
  const key=name.replaceAll('\\','/');
  const digest=createHash('sha256').update(fs.readFileSync(path.join(base,name))).digest();
  hash.update(key).update('\0').update(digest);
  files.set(key,digest.toString('hex'));
 }
 const build=hash.digest('hex');
 assert.equal(build,JSON.parse(fs.readFileSync(path.join(root,'build.json'),'utf8')).build,'frozen build mismatch');
 return {build,files};
}
export function correlate(text,files){
 const sites=new Map(),breaches=[];
 const totals={windows:0,calls:0,slow:0,failures:0,overflow:0,unlistedSlow:0,unlistedFailures:0,lagMaxMs:0};
 const lines=text.split('\n');
 const partial=!!lines.pop();
 for(const line of lines){
  if(!line.trim())continue;
  const r=JSON.parse(line);
  if(r.event!=='sample')continue;
  const {io,seq,lagMaxMs,lagP95ms,lagP99ms}=r;
  assert.equal(seq,++totals.windows,'gap or duplicate in window sequence');
  assert.ok([lagMaxMs,lagP95ms,lagP99ms].every(v=>Number.isFinite(v)&&v>=0));
  const breach=lagP95ms>20||lagP99ms>50||lagMaxMs>100;
  if(breach)breaches.push(seq);
  totals.lagMaxMs=Math.max(totals.lagMaxMs,lagMaxMs);
  for(const k of ['calls','slow','failures','overflow']){
   assert.ok(Number.isSafeInteger(io[k])&&io[k]>=0);
   totals[k]+=io[k];
  }
  function add(op,source,type,count,ms){
   assert.ok(Number.isSafeInteger(count)&&count>0&&Number.isFinite(ms)&&ms>=0);
   const match=/^src\/(.+):(\d+)$/.exec(source);
   const ids=match&&index.get(files.get(match[1])+' '+op+' '+source.slice(4));
   const id=ids?.size===1?[...ids][0]:null;
   const key=(id??'unmapped')+' '+type;
   const reference=ledger.get(id);
   const item=sites.get(key)??{id,site:reference?.current,phase:reference?.phase,type,count:0,windows:0,breaches:0,peakMs:null};
   item.count+=count;
   if(item.last!==seq){item.windows++;item.last=seq;item.breaches+=Number(breach)}
   if(type==='slow')item.peakMs=Math.max(item.peakMs??0,ms);
   sites.set(key,item);
  }
  let slow=io.slow,fail=io.failures;
  for(const x of io.top){
   add(x.op,x.source,'slow',x.count,x.maxMs);slow-=x.count;
  }
  for(const [key,n] of Object.entries(io.faults??{})){
   const [src,op,code]=key.split(' ');
   const kind=/^(ENOENT|EACCES|EPERM|EBUSY|ENOSPC|ENOTDIR|EISDIR|EIO|EMFILE|EROFS)$/.test(code)?code:'OTHER';
   add(op,src,kind,n,0);fail-=n;
  }
  assert.ok(slow>=0&&fail>=0,'invalid counters');
  totals.unlistedSlow+=slow;totals.unlistedFailures+=fail;
 }
 return {...totals,partial,breaches,sites:[...sites.values()]};
}
export function snapshot(root){
 assert.ok(fs.existsSync(path.join(root,'.isolated91')),'isolated soak folder required');
 const {build,files}=identify(root);
 const phases={};
 for(const phase of ['idle','mixed','continuous']){
  const file=path.join(root,phase+'.jsonl');
  if(fs.existsSync(file))phases[phase]=correlate(fs.readFileSync(file,'utf8'),files);
 }
 assert.ok(Object.values(phases).some(x=>x.windows),'no completed sample');
 return {build,phases};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert.ok(process.argv.length>2,'provide isolated soak directories');
 console.log(JSON.stringify(process.argv.slice(2).map(snapshot),null,2));
}
