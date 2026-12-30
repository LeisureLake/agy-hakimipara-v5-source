import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {atomicWriteJson,registerConfigSnapshotHook} from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import {createCompanionSources} from '../.runtime-ts/src/bridge/v5-companion-sources.js';
import {createAdminLegacyAndPokeHandlers} from '../.runtime-ts/src/bridge/admin-legacy-and-poke.js';
import {handleAgySchedule} from '../.runtime-ts/src/v5/workspace-settings.js';
import {createWaitAndInspectRoutes} from '../.runtime-ts/src/routes/social-v2-wait-and-inspect.js';
const date='2026-07-01', key='qq:private:101', now=Date.parse(date+'T03:00:00+08:00');
const slots=[{start:'00:00',end:'23:59',activity:'sample'}];
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function fixture(t){
 const ROOT=fs.mkdtempSync(join(tmpdir(),'schedule-busy-')),STATE_DIR=join(ROOT,'state');
 const cfg={ncm:{processHookEnabled:false}},empty=()=>({});
 const previous=globalThis.__runtimeDbClose,previousNcm=globalThis.__qqCatStopNcm;
 globalThis.__runtimeDbClose=undefined;
 t.after(async()=>{
  registerConfigSnapshotHook('',null);
  globalThis.__qqCatStopNcm?.();
  await globalThis.__runtimeDbClose?.();
  globalThis.__runtimeDbClose=previous;globalThis.__qqCatStopNcm=previousNcm;
  await fs.promises.rm(ROOT,{recursive:true,force:true,maxRetries:3});
 });
 const {agyDailySchedule:api}=createCompanionSources({
  ROOT,STATE_DIR,atomicWriteJson,getCfg:()=>cfg,getSemanticAux:()=>null,log:()=>{},
  refImageStore:{list:()=>[]},readRoleState:()=>({role:'test'}),readRoleContent:()=>'',
 },cfg);
 const config=join(api.scheduleDir,'config.json'), map=join(api.scheduleDir,'session-overrides.json');
 const day=join(api.scheduleDir,'days',date+'.json');
 fs.mkdirSync(dirname(day),{recursive:true});
 write(config,{enabled:true,generateHour:8,extra:111}); write(map,{other:false});
 write(day,{date,slots,extra:112});
 const ctx={agyDailySchedule:api};
 const replies=[];
 const {handleAdminSlashCommand}=createAdminLegacyAndPokeHandlers({...ctx,getApi:empty,getState:empty,getSocial:empty,getSocialV2:empty,sendToQQ:async(_,v)=>replies.push(v)});
 const qq=(id=key,on=false)=>handleAdminSlashCommand({isOwner:true,plainContent:on?'/life on':'/life off',key:id});
 async function post(route,value,req={method:'POST',headers:{}}){
  const url=new URL('http://localhost/api/'+route);
  const results=[];
  const io={readBody:async()=>value,sendJson:(v,status=200)=>results.push({v,status})};
  const done=route.startsWith('socialV2/') ? await createWaitAndInspectRoutes(ctx)(req,{},url,io) : await handleAgySchedule({ctx,req,url,...io});
  assert.equal(done,true);assert.equal(results.length,1);
  return results[0];
 }
 const paths={config:()=>post('agy-schedule/config',{generateHour:9}),map:()=>qq(),day:()=>post('agy-schedule/save-day',{date,slots}),generate:()=>post('agy-schedule/generate',{day:date}),adjust:()=>post('socialV2/schedule-adjust',{key,date,start:'14:00',end:'15:00',activity:'walk'}),tick:()=>api.runTick(now)};
 return {ROOT,api,config,map,day,post,qq,replies,paths};
}
const busy=()=>Object.assign(Error('fixture'),{code:'EBUSY'});
function block(t,target,action){
 const counts={rename:0,inPlace:0,sync:0};
 for(const [obj,suffix] of [[fs,'Sync'],[fs.promises,'']]){
  for(const op of ['rename','writeFile']){
   const method=op+suffix,actual=obj[method];
   t.mock.method(obj,method,(...args)=>{
    if([target].flat().includes(args[+(op==='rename')])){
     if(suffix) counts.sync++;
     if(op==='rename'){counts.rename++;throw busy()}
     counts.inPlace++;
     if(action)action(counts);
     if(counts.inPlace<=2)throw busy();
    }
    return actual(...args);
   });
  }
 }
 return counts;
}
for(const route of ['config','map','day','generate','tick','adjust']){
 test('schedule busy online '+route,async t=>{
  const fx=fixture(t);
  const target=route==='config'?fx.config:route==='map'?fx.map:fx.day;
  if(route==='tick')fs.unlinkSync(target);
  let snapshots=0;
  const hook=()=>{throw Error('sync hook')};
  hook.async=async file=>{if(file===target)snapshots++};
  registerConfigSnapshotHook(target,hook);
  const counts=block(t,target);
  const start=performance.now(),ticks=[start];
  const interval=setInterval(()=>ticks.push(performance.now()),5);
  let result,elapsed;
  try{result=await fx.paths[route]();elapsed=performance.now()-start;await pause(10)}finally{clearInterval(interval)}
  const gaps=ticks.slice(1).map((v,i)=>v-ticks[i]);
  const sorted=gaps.toSorted((a,b)=>a-b),pct=p=>+sorted[Math.ceil(p*sorted.length)-1]?.toFixed(2);
  console.log(JSON.stringify({route,...counts,snapshots,elapsed:+elapsed.toFixed(2),first:+gaps[0]?.toFixed(2),p95:pct(.95),p99:pct(.99),max:pct(1)}));
  if(route==='map'){assert.equal(fx.replies.length,1);assert.deepEqual(read(target),{other:false,[key]:false})}
  else if(route==='tick')assert.ok(read(target).slots.length);
  else{
   assert.equal(result.v.ok,true);
   assert.equal(read(target).extra,route==='config'?111:112);
   if(route==='config')assert.equal(read(target).generateHour,9);
   if(route==='adjust')assert.ok(read(target).slots.some(s=>s.activity==='walk'));
  }
  assert.equal(fs.readdirSync(dirname(target)).filter(s=>s.endsWith('.tmp')).length,0);
  assert.deepEqual(counts,{rename:4,inPlace:3,sync:0});
  assert.equal(snapshots,1);
  assert.ok(gaps.length>8);
 });
}
test('ordered config merge, session and same-day changes survive restart',async t=>{
 const {api,config,map,day,post,qq,ROOT}=fixture(t);
 const {createAgyDailySchedule}=await import('../.runtime-ts/src/agy-daily-schedule.js');
 const [a,b,c,d]=await Promise.all([
  post('agy-schedule/config',{generateHour:17}),post('agy-schedule/config',{linkImageStudio:false}),
  post('agy-schedule/save-day',{date,slots:[{...slots[0],activity:'manual'}]}),
  post('socialV2/schedule-adjust',{date,key,start:'10:00',end:'11:00',activity:'edit'}),
  qq('qq:private:102'),qq('qq:private:103'),qq(key,true)
 ]);
 for(const r of [a,b,c,d])assert.equal(r.v.ok,true);
 const restart=createAgyDailySchedule({rootDir:ROOT,atomicWriteJson});
 assert.deepEqual(read(map),{other:false,'qq:private:102':false,'qq:private:103':false,[key]:true});
 assert.equal(restart.isSessionEnabled('qq:private:102'),false);
 assert.equal(read(config).extra,111);
 assert.equal(api.getConfig().generateHour,17);
 assert.equal(restart.getConfig().linkImageStudio,false);
 assert.equal(read(day).extra,112);
 assert.deepEqual(restart.getDay(date).slots.map(s=>s.activity),['manual','edit','manual']);
});
test('pending config: no premature success, mixed sync writer rejected, aborted caller cannot publish',async t=>{
 const {api,config,post,map,qq}=fixture(t);
 const controller=Promise.withResolvers(), entered=Promise.withResolvers();
 const hook=()=>assert.fail('must use async snapshot');
 hook.async=async()=>{entered.resolve();await controller.promise};
 registerConfigSnapshotHook(config,hook);
 const req={method:'POST',headers:{},aborted:false};
 let acknowledged=false;
 const action=post('agy-schedule/config',{generateHour:17},req).then(res=>{acknowledged=true;return res});
 await entered.promise;
 try{
  assert.equal(api.getConfig().generateHour,8);
  assert.equal(read(config).generateHour,8);
  await qq(); // Different file, deliberately held config snapshot.
  assert.equal(read(map)[key],false);
  assert.equal(acknowledged,false);
  assert.throws(()=>api.updateConfig({generateHour:20}),{code:'EBUSY'});
  req.aborted=true;
 }finally{controller.resolve()}
 assert.equal((await action).v.ok,false);
 assert.equal(api.getConfig().generateHour,8);
 assert.equal(read(config).generateHour,8);
 assert.equal((await post('agy-schedule/config',{generateHour:19})).v.ok,true);
 assert.equal(read(config).generateHour,19);
});
test('external corruption during fallback cannot be overwritten',async t=>{
 const {day,paths}=fixture(t);
 const external=fs.writeFileSync;
 const counts=block(t,day,({inPlace})=>{if(inPlace===1)external(day,'{"bad"')});
 const reply=await paths.day();
 assert.equal(reply.v.ok,false);
 assert.equal(counts.inPlace,1);
 assert.equal(fs.readFileSync(day,'utf8'),'{"bad"');
 assert.deepEqual(fs.readdirSync(dirname(day)),[date+'.json']);
});
for(const reason of ['EACCES','ENOSPC','EBUSY']){
 test('online schedule refuses '+reason+' and recovers on retry',async t=>{
  const {api,config,map,day,paths,replies}=fixture(t);
  const targets=[config,map,day],prior=targets.map(read);
  if(reason==='EBUSY'){
   block(t,targets,()=>{throw busy()});
  }else{
   const op=reason==='EACCES'?'stat':'writeFile', fn=fs.promises[op];
   t.mock.method(fs.promises,op,(file,...args)=>{
    if(targets.some(f=>file===f||String(file).startsWith(f+'.')))throw Object.assign(Error('secret-fixture'),{code:reason});
    return fn(file,...args);
   });
  }
  const [a,,b]=await Promise.all([paths.config(),paths.map(),paths.day()]);
  assert.equal(a.v.ok,false); assert.equal(b.v.ok,false);
  assert.match(replies[0],/未保存/);
  assert.doesNotMatch(JSON.stringify([a,b,replies]),/secret-fixture|schedule-busy/);
  assert.deepEqual(targets.map(read),prior);
  assert.equal(api.getConfig().generateHour,8);
  assert.equal(fs.readdirSync(api.scheduleDir,{recursive:true}).some(s=>s.endsWith('.tmp')),false);
  t.mock.restoreAll();
  const [c,,d]=await Promise.all([paths.config(),paths.map(),paths.day()]);
  assert.equal(c.v.ok,true);assert.equal(d.v.ok,true);
  assert.equal(read(map)[key],false);
  assert.equal(read(config).generateHour,9);
 });
}
test('read-only online prompts do not queue hidden writes and cancelled generation never replaces the file',async t=>{
 const {api,day}=fixture(t);
 fs.unlinkSync(day);
 const entered=Promise.withResolvers(),controller=Promise.withResolvers();
 const hook=()=>assert.fail('must use async snapshot');
 hook.async=async()=>{entered.resolve();await controller.promise};
 registerConfigSnapshotHook(day,hook);
 const prompt=api.buildPromptInjection(key,now);
 assert.ok(prompt);
 assert.equal(api.buildPromptInjection(key,now),prompt);
 assert.equal(fs.existsSync(day),false);
 const tick=api.runTick(now);
 await entered.promise;
 api.stopAutoScheduler();
 controller.resolve();
 await tick;
 assert.equal(fs.existsSync(day),false);
 await api.runTick(now);
 assert.ok(read(day).slots.length>0);
});
