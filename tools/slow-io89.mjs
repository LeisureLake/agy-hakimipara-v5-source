// Explicit diagnostic preload for a single bridge process. No file arguments or error text.
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {getCallSites} from 'node:util';
import {isMainThread} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {monitorEventLoopDelay} from 'node:perf_hooks';

const methods='access appendFile chmod close copyFile exists fstat fsync link lstat mkdir mkdtemp open read readFile readdir realpath rename rm rmdir stat statfs unlink writeFile'.split(' ');
let active=false;
export function installSlowMonitor(thresholdMs=5){
 if(!Number.isFinite(thresholdMs)||thresholdMs<0)throw RangeError('Invalid IO threshold');
 if(active)throw Error('IO monitor already running');
 const allowed=new Set(fs.readFileSync(new URL('../docs/architecture88-modules.csv',import.meta.url),'utf8')
  .split(/\r?\n/).map(row=>row.split(',')[0]).filter(name=>/^src\/[a-zA-Z0-9_./-]+\.m?js$/.test(name)));
 const root=pathToFileURL(resolve(process.argv[1]||'.','../..')+'/').href;
 const locations=new Map(),undo=[];
 const loop=monitorEventLoopDelay({resolution:10});
 let nested=false,calls=0,slow=0,failures=0,maxMs=0,overflow=0,since=performance.now();
 function record(op,ms,failed){
  calls++;if(failed)failures++;
  maxMs=Math.max(maxMs,ms);
  if(ms<thresholdMs)return;
  slow++;
  let source='other';
  for(const site of getCallSites(10,{sourceMap:false})){
   if(!site.scriptName.startsWith(root))continue;
   const file=site.scriptName.slice(root.length);
   if(allowed.has(file)){source=file+':'+site.lineNumber;break}
  }
  const key=op+' '+source;
  if(!locations.has(key)&&locations.size>=128){overflow++;return}
  const row=locations.get(key)??{op,source,count:0,failed:0,totalMs:0,maxMs:0};
  row.count++;row.failed+=Number(failed);row.totalMs+=ms;row.maxMs=Math.max(row.maxMs,ms);
  locations.set(key,row);
 }
 function wrap(obj,key,op=key){
  const original=obj[key];
  const proxy=new Proxy(original,{apply(fn,self,args){
   if(nested)return Reflect.apply(fn,self,args);
   nested=true;
   const begin=performance.now();
   let failed=true;
   try{const result=Reflect.apply(fn,self,args);failed=false;return result}
   finally{
    try{record(op,performance.now()-begin,failed)}catch{overflow++}
    nested=false;
   }
  }});
  obj[key]=proxy;undo.push(()=>{if(obj[key]===proxy)obj[key]=original});
 }
 let closed=false;
 function stop(){
  if(closed)return;
  closed=true;loop.disable();
  for(const restore of undo.reverse())restore();
  syncBuiltinESMExports();active=false;
 }
 function snapshot(){
  const now=performance.now();
  const sample={elapsedMs:now-since,thresholdMs,calls,slow,failures,maxMs,overflow,
   loopP95ms:loop.count?loop.percentile(95)/1e6:null,loopP99ms:loop.count?loop.percentile(99)/1e6:null,
   loopMaxMs:loop.count?loop.max/1e6:null,
   top:[...locations.values()].sort((a,b)=>b.totalMs-a.totalMs).slice(0,12)};
  since=now;calls=slow=failures=maxMs=overflow=0;locations.clear();loop.reset();
  return sample;
 }
 try{
  wrap(fs.realpathSync,'native','realpathSync.native');
  for(const name of methods)wrap(fs,name+'Sync');
  syncBuiltinESMExports();loop.enable();active=true;
 }catch(error){stop();throw error}
 return {snapshot,stop};
}
if(isMainThread && process.env.HAKIMI_SLOW_IO89==='1' && /[\\/]src[\\/]bridge\.js$/.test(process.argv[1]||'')){
 const monitor=installSlowMonitor();
 const report=()=>{if(!process.stderr.writableNeedDrain&&process.stderr.writable)
  process.stderr.write('[io89] '+JSON.stringify(monitor.snapshot())+'\n')};
 const timer=setInterval(report,60000);timer.unref();
 process.once('exit',()=>{clearInterval(timer);report();monitor.stop()});
}
