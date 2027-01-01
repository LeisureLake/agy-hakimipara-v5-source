// Synthetic OneBot and real bridge processes only. Never pass a user profile or live config.
import { fork } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const idleOnly=process.env.HAKIMI_IDLE91==='1';
const soak=Number(process.env.HAKIMI_SOAK89_SECONDS||0);
const mixed=soak&&!idleOnly&&process.env.HAKIMI_MIXED93==='1' ? await import('./soak93.mjs') : null;
const liteSoak=!!soak&&process.env.HAKIMI_LITE127==='1';
if(liteSoak)assert.ok(!mixed&&!idleOnly);
const interval=Number(process.env.HAKIMI_SOAK89_INTERVAL||60);
assert.ok(Number.isInteger(soak)&&soak>=0&&soak<=259200);
assert.ok(Number.isInteger(interval)&&interval>=1&&interval<=3600);
const root=path.resolve(import.meta.dirname,'../.runtime-ts');
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'cat-lite86-'));
const meter=path.join(scratch,'meter.mjs');
const token=randomUUID(), owner=900001;
const samples=Number(process.env.LITE86_SAMPLES || 12);
const rounds=Number(process.env.LITE86_ROUNDS || (soak?1:3));
const idle=Number(process.env.LITE86_IDLE || 2500);
const server=net.createServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const port=server.address().port;
server.close();
await once(server,'close');
const url='http://127.0.0.1:'+port;
const configs={consolePort:port,consoleToken:token,ownerQQ:owner,allow:{private:[owner],groups:[]},
  onebot:{mode:'ws-reverse',reversePath:'/onebot/v11/ws',accessToken:token,launcher:{enabled:false}},
  sendDelayMs:0,backend:'agy-cli',agy:{backendMode:'cli'},wechat:{enabled:false},
  extensions:{scheduler:{enabled:true,allowedExtensions:[]}}, workspaceTitle:'synthetic'};
const model=mixed&&process.env.HAKIMI_RECOVERY101==='1'?await mixed.createSyntheticModel():null;
if(liteSoak)configs.liteRuntime=true;
if(model)configs.agy=model.config;
if(soak)assert.ok(rounds===1&&Number.isInteger(samples)&&samples>=1&&samples<=100);
const probe=new URL('./slow-io89.mjs',import.meta.url).href;
const monitor=`
import net from 'node:net';
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {isMainThread} from 'node:worker_threads';
import {createHook} from 'node:async_hooks';
const original=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 const a=Array.isArray(args[0])?args[0]:args;
 const host=a[0]?.host||a[1];
 if(!['127.0.0.1','::1','localhost'].includes(host)) throw Error('offline fixture');
 return original.apply(this,args);
};
if (isMainThread) {
 const slow=${soak?('((await import('+JSON.stringify(probe)+')).installSlowMonitor(5,{errors:true}))'):'null'};
 if(slow) process.once('disconnect',()=>process.emit('SIGINT'));
 const fallback=${mixed?'(await import('+JSON.stringify(new URL('./soak93.mjs',import.meta.url).href)+')).readFallback':'null'};
 ${mixed?"await (await import("+JSON.stringify(new URL('./soak93.mjs',import.meta.url).href)+")).traceImportPhases();":""}
 const timers=new Set(),workers=new Set(),hosts=new Set(),workerStarts=[];
 createHook({init(id,type){
   if(type==='Timeout')timers.add(id);
   if(type==='WORKER'||type==='PROCESSWRAP'){
     const owner=new Error().stack.split('\\n').find(s=>s.includes('/src/'))?.split('/src/')[1]||'other';
     if(type==='WORKER') workers.add(id);
     if(type==='PROCESSWRAP'&&owner.includes('plugin-host')) hosts.add(id);
     if(!slow||workerStarts.length<256)workerStarts.push(owner);
   }
 },destroy(id){timers.delete(id);workers.delete(id);hosts.delete(id)}}).enable();
 const lag=monitorEventLoopDelay({resolution:5});
 let start, cpu;
 process.on('message',key=>{
   if(key==='tokens93' && fallback)return fallback(process.cwd()).then(value=>process.send(value));
   if(key==='io89')return process.send(slow.snapshot());
   if(key==='stop')return process.emit('SIGINT');
   if(key==='reset'){
     start=performance.now();cpu=process.cpuUsage();lag.enable();lag.reset();
     process.send({ready:true});return;
   }
   const used=process.cpuUsage(cpu);
   const resources=process.getActiveResourcesInfo();
   process.send({heapMiB:process.memoryUsage().heapUsed/1048576,rssMiB:process.memoryUsage().rss/1048576,
     cpuPct:(used.user+used.system)/(performance.now()-start)/10,
     handles:resources.filter(k=>!['Timeout','Immediate'].includes(k)).length,
     workers:workers.size,pluginHosts:hosts.size,timers:timers.size,lagP95ms:lag.percentile(95)/1e6,lagP99ms:lag.percentile(99)/1e6,lagMaxMs:lag.max/1e6,resources,workerStarts});
 });
}`;
async function request(route='/api/system/lite-runtime',body) {
 const res=await fetch(url+route,{method:body?'POST':'GET',headers:{'x-console-token':token,'content-type':'application/json'},
   body:JSON.stringify(body),signal:AbortSignal.timeout(2500)});
 const data=await res.json();
 assert.equal(data.ok,true,'synthetic console request failed: '+route);return data;
}
async function startup(child) {
 const deadline=Date.now()+20000;
 while(Date.now()<deadline && child.exitCode===null){
   try{return await request()}catch(e){if(e.name==='AssertionError')throw e;await pause(60)}
 }
 throw Error('bridge not ready, status '+child.exitCode);
}
function ask(child,key) {
 const result=once(child,'message',{signal:AbortSignal.timeout(3500)});
 child.send(key);return result.then(([v])=>v)
}
async function qqProbe(id,concurrent,dir){
 const replies=[];let checking=false;
 const ws=new WebSocket(url.replace('http','ws')+'/onebot/v11/ws?access_token='+token);
 let received=0;
 const latency=[];
 const open=once(ws,'open',{signal:AbortSignal.timeout(4000)});
 ws.addEventListener('message',ev=>{
   const msg=JSON.parse(ev.data);
   const data={get_login_info:{user_id:900002,nickname:'bot'},get_group_list:[],get_friend_list:[],get_status:{online:true,good:true}};
   if(model)assert.notEqual(msg.action,'send_group_msg','unexpected group delivery');
   if(msg.action==='send_private_msg'||msg.action==='send_msg'){
     assert.ok(String(msg.params.user_id)===String(owner),'unexpected recipient');
     if(checking)replies.push(JSON.stringify(msg.params.message));
     else received++;
   }
   ws.send(JSON.stringify({echo:msg.echo,status:'ok',retcode:0,data:data[msg.action]??{message_id:received+1000}}));
 });
 try {
   await open;
   ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),self_id:900002,post_type:'meta_event',meta_event_type:'lifecycle',sub_type:'connect'}));
   await pause(300);
   const [work]=await Promise.all([concurrent?.(),exchange()]);
   if (soak && !idleOnly) { await pause(120); assert.equal(received,samples,'unexpected duplicate reply'); }
   if(model){
    checking=true;
    const send=(text,offset)=>ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),self_id:900002,post_type:'message',message_type:'private',sub_type:'friend',
      user_id:owner,message_id:id*1000+offset,message:[{type:'text',data:{text}}],raw_message:text,sender:{user_id:owner,nickname:'test'}}));
    work.recovery=await mixed.checkRecovery({dir,seq:id,request,model,send,replies,key:'qq:private:'+owner});
   }
   return {latency:latency.sort((a,b)=>a-b)[Math.ceil(.95*latency.length)-1],work};
 } finally {ws.close()}
 async function exchange(){
   for(let i=0;i<samples;i++){
     const t=performance.now();
     ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),self_id:900002,post_type:'message',message_type:'private',sub_type:'friend',
       user_id:owner,message_id:id*1000+i+1,message:[{type:'text',data:{text:'/status'}}],raw_message:'/status',sender:{user_id:owner,nickname:'test'}}));
     while(received<=i&&performance.now()-t<4000)await pause(1);
     assert.equal(received,i+1,'expect one QQ reply per command');
     latency.push(performance.now()-t);
   }
 }
}
async function consoleScenario() {
 const name='SyntheticCard',renamed='SyntheticCardNew';
 await request('/api/roles/create',{name,content:'This is a synthetic profile for the single test user.'});
 await request('/api/roles/update',{name,content:'An altered sample card for the isolated test user.'});
 await request('/api/roles/content?name='+name);
 await request('/api/roles/rename',{from:name,to:renamed});
 await request('/api/roles/delete',{name:renamed});
}
async function observe(child,dir) {
 const start=performance.now();
 let previous=start,seq=0;
 const write=record=>console.log(JSON.stringify({at:new Date().toISOString(),...record}));
 write({event:'start',liteSoak,idleOnly,mixed93:!!mixed,recovery101:!!model,seconds:soak,interval,samples,io:await ask(child,'io89')});
 do {
   await ask(child,'reset');
   seq++;
   let replyP95ms=0,work;
   if(!idleOnly){
     if(mixed)await mixed.stageWindow(dir,seq);
     const probe=await qqProbe(seq,mixed?
       ()=>mixed.mixedWindow(dir,seq,request,()=>ask(child,'tokens93')):
       async()=>{
         assert.equal((await request()).active,liteSoak);
         if(liteSoak){
           const {status}=await request('/api/live/status?limit=1');
           const queued=status.sessions.reduce((sum,item)=>sum+item.queued,0);
           assert.equal(queued,0);
           return {queued};
         }
       },dir);
     replyP95ms=probe.latency;
     work=probe.work;
   }
   const remaining=Math.min(seq*interval,soak)*1000-(performance.now()-start);
   if(remaining>0)await pause(Math.ceil(remaining)+1);
   const {heapMiB,rssMiB,cpuPct,handles,workers,pluginHosts,timers,lagP95ms,lagP99ms,lagMaxMs}=await ask(child,'measure');
   const io=await ask(child,'io89');
   const now=performance.now();
   write({event:'sample',seq,...work,elapsedMs:now-start,windowMs:now-previous,replyP95ms,heapMiB,rssMiB,cpuPct,reconnects:idleOnly?0:1,
     handles,workers,pluginHosts,timers,lagP95ms,lagP99ms,lagMaxMs,io});
   previous=now;
   if(process.env.HAKIMI_SOAK89_STOP && await fs.stat(process.env.HAKIMI_SOAK89_STOP)
     .then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e}))throw Error('stopped by operator');
 }while(performance.now()-start<soak*1000);
 return {samples:seq,elapsedMs:performance.now()-start};
}
async function measure(dir,active,id,next) {
 const t0=performance.now();
 const capture=process.env.HAKIMI_IO_PROFILE;
 const extra=capture?['--import',new URL('./profile-io86.mjs',import.meta.url).href]:[];
 const child=fork(path.join(root,'src/bridge.js'),[],{cwd:dir,silent:true,execArgv:['--import',pathToFileURL(meter).href,...extra],
   env:{...(capture?{HAKIMI_IO_PROFILE:capture,HAKIMI_IO_SYNTHETIC:active?'bridge-lite':'bridge-full'}:{}),
       SystemRoot:process.env.SystemRoot,HOME:dir,USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,TEMP:dir,TMP:dir,PATH:dir,
     QQ_CAT_DATA_DIR:dir,QQ_CAT_SUPERVISED:'1',NO_COLOR:'1'}});
 const exit=once(child,'exit');
 let lastTick=performance.now(),parentLagMs=0;
 const heartbeat=mixed&&setInterval(()=>{
   const now=performance.now();
   parentLagMs=Math.max(parentLagMs,Math.round(now-lastTick-250));lastTick=now;
 },250);
 heartbeat?.unref?.();
 let watchdogFired=false;
 let restarting=false,primary,stage='unknown',stopReceived=false;
 if(mixed)createInterface({input:child.stderr}).on('line',line=>{
   const match=/^\[phase107\] (request|staging|publish|switch|retire|cleanup|complete|stop)$/.exec(line);
   if(match?.[1]==='stop')stopReceived=true;
   else if(match){
     stage=match[1];
     if(stage==='request'){parentLagMs=0;lastTick=performance.now()}
   }
 });
 let log='';
 for(const stream of [child.stdout,child.stderr])stream.on('data',s=>{log=(log+s).slice(-1800)});
 try{
   const mode=await startup(child);
   const bootMs=performance.now()-t0;
   assert.equal(mode.active,active);assert.equal(mode.pending,false);
   await pause(750);
   if(soak)return await observe(child,dir);
   await ask(child,'reset');
   await pause(idle);
   const {resources,workerStarts,...rest}=await ask(child,'measure');
   if (active) assert.equal(workerStarts.some(s=>/extension|plugin-host|ncm-together/.test(s)),false);
   console.error(workerStarts);
   const exercise=process.env.HAKIMI_IO_SCENARIOS==='1';
   const [{latency:replyP95ms}]=await Promise.all([qqProbe(id),exercise?consoleScenario():null]);
   const {lagP99ms,lagP95ms,lagMaxMs}=await ask(child,'measure');
   if(next!==null){
     const state=await request(undefined,{liteRuntime:next});
     assert.equal(state.active,active);assert.equal(state.pending,next!==active);assert.equal(state.saved,next);
     const restart=await request('/api/restart?recycle=1&noSelfSpawn=1',{});
     assert.equal(restart.selfRespawn,false);assert.equal(restart.previousBootId,mode.bootId);
     restarting=true;
   }
   const disk=JSON.parse(await fs.readFile(path.join(dir,'config.json'),'utf8'));
   assert.equal(disk.consolePort,port);assert.equal(disk.extensions.scheduler.enabled,true);
   return {mode:active?'lite':'full',bootMs,...rest,lagP99ms,lagP95ms,lagMaxMs,replyP95ms};
 }catch(error){primary=error;if(!soak)console.error(log.replaceAll(token,'[fixture]'));throw error}
 finally{
   const atFailure=stage,started=performance.now();
   if(child.connected&&!restarting)child.send('stop');
   const timer=setTimeout(()=>{watchdogFired=true;child.kill()},6000);
   const [code,signal]=await exit;clearTimeout(timer);if(heartbeat)clearInterval(heartbeat);
   if(soak&&(primary||watchdogFired||signal||code!==0))console.error('soak-failure '+JSON.stringify({
     stage:atFailure,lastStage:stage,stopReceived,signal,code,watchdogFired,parentLagMs,exitMs:Math.round(performance.now()-started)
   }));
   try{
     assert.equal(watchdogFired,false,'no forced termination');
     assert.equal(signal,null,'no forced termination');
     assert.equal(code,0,'bridge must release the port cleanly');
   }catch(shutdown){
     if(primary)throw new AggregateError([primary,shutdown],'probe failed and bridge shutdown failed',{cause:primary});
     throw shutdown;
   }
 }
}
const rows=[];
try{
 await fs.writeFile(meter,monitor);
 for(let round=0;round<rounds;round++){
   const dir=path.join(scratch,'r'+round);await fs.mkdir(dir);
   await fs.writeFile(path.join(dir,'config.json'),JSON.stringify(configs));
   const ext=path.join(dir,'extensions','lite-fixture');
   await fs.mkdir(ext,{recursive:true});
   await fs.writeFile(path.join(ext,'extension.json'),JSON.stringify({id:'lite-fixture',name:'Synthetic',version:'1.0.0',main:'index.mjs'}));
   await fs.writeFile(path.join(ext,'index.mjs'),"export default {id:'lite-fixture',name:'Synthetic',commands:{}};");
   if(soak){
     const result=await measure(dir,liteSoak,1,null);
     console.log(JSON.stringify({event:'complete',...result}));
     break;
   }
   // Precondition the per-round profile so first-use migrations are excluded in both modes.
   await measure(dir,false,1000+round,false);
   for(const [active,next] of [[false,true],[true,false],[false,null]]){
     const row=await measure(dir,active,rows.length+1,next);
     rows.push(row); console.error(JSON.stringify(row));
   }
 }
 if(!soak){
 const averages={};
 for(const mode of ['full','lite']){
   const group=rows.filter(r=>r.mode===mode);
   averages[mode]=Object.fromEntries(Object.keys(group[0]).filter(k=>k!=='mode').map(k=>[k,group.reduce((n,r)=>n+r[k],0)/group.length]));
 }
 console.log(JSON.stringify({runtime:process.version,platform:process.platform,rounds,idle,samples,rows,averages},null,2));
 }
}finally{model?.close();await fs.rm(scratch,{recursive:true,force:true,maxRetries:5})}
