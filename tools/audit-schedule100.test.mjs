import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const {createAgyDailySchedule}=await import(new URL('../.runtime-ts/src/agy-daily-schedule.js',import.meta.url));
const date='2026-07-01',now=Date.parse(date+'T12:00:00+08:00');
const slots=[{start:'00:00',end:'23:59',activity:'synthetic only'}];
function create(t,extra={}){
 const rootDir=fs.mkdtempSync(path.join(os.tmpdir(),'safe-day-'));
 t.after(()=>fs.promises.rm(rootDir,{recursive:true,force:true,maxRetries:3}));
 const api=createAgyDailySchedule({rootDir,...extra});
 fs.mkdirSync(path.join(api.scheduleDir,'days'),{recursive:true});
 return {api,config:path.join(api.scheduleDir,'config.json'),map:path.join(api.scheduleDir,'session-overrides.json'),day:path.join(api.scheduleDir,'days',date+'.json')};
}
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));

for(const kind of ['config','map','day']){
 for(const issue of ['broken','shape','EACCES','EIO','invalid-utf8']){
  test('schedule '+kind+' preserves existing bytes on '+issue,async t=>{
   let requests=0;
   const fx=create(t,{chatJsonFn:async()=>{requests++;return {slots}}});
   const file=fx[kind],{api}=fx;
   const good={config:{enabled:true},map:{blocked:false},day:{slots}}[kind];
   write(file,good);
   if(issue==='broken')fs.writeFileSync(file,'{"secret-marker":');
   if(issue==='shape')write(file,{config:[],map:{blocked:'false'},day:{slots:[{}]}}[kind]);
   if(issue==='invalid-utf8')fs.writeFileSync(file,Buffer.concat([Buffer.from('{"'),Buffer.of(255),Buffer.from('":true}')]));
   const before=fs.readFileSync(file);
   if(issue.startsWith('E')){
    const key=issue==='EACCES'?'statSync':'readFileSync';
    const actual=fs[key];
    t.mock.method(fs,key,(f,...args)=>{
     if(f===file)throw Object.assign(Error('synthetic'),{code:issue});
     return actual(f,...args);
    });
   }
   if(kind==='config'){
    assert.equal(api.getConfig().enabled,false);
    assert.throws(()=>api.updateConfig({generateHour:8}),/日程/);
   }else if(kind==='map'){
    assert.equal(api.isSessionEnabled('blocked'),false);
    assert.equal(api.buildPromptInjection('blocked',now),'');
    assert.throws(()=>api.setSessionEnabled('other',true),/日程/);
   }else{
    await api.runTick(now);
    assert.equal(api.buildPromptInjection('test',now),'');
    assert.equal(api.getCurrentSlot(now).current,null);
    assert.throws(()=>api.saveDay(date,{slots}),/日程/);
    await assert.rejects(api.generateDay({dateStr:date,force:true}),/日程/);
    assert.equal(requests,0);
   }
   t.mock.restoreAll();
   assert.deepEqual(fs.readFileSync(file),before);
   write(file,good);
   if(kind==='config')assert.equal(api.updateConfig({generateHour:8}).enabled,true);
   if(kind==='map')assert.equal(api.setSessionEnabled('other',true),true);
   if(kind==='day')assert.equal(api.getDay(date).slots[0].activity,'synthetic only');
  });
 }
}
test('missing schedule initializes and valid fields survive a settings change',async t=>{
 const {api,config,map,day}=create(t);
 assert.equal(api.getConfig().enabled,true);
 api.setSessionEnabled('first',false);api.setSessionEnabled('second',true);
 assert.deepEqual(read(map),{first:false,second:true});
 write(config,{enabled:true,legacy:{keep:42}});
 api.updateConfig({generateHour:10});
 assert.equal(read(config).legacy.keep,42);
 await api.runTick(now);
 assert.ok(read(day).slots.length>0);
});
test('a late model result cannot overwrite a manual revision',async t=>{
 let release;
 const result=new Promise(resolve=>{release=resolve});
 const {api,day}=create(t,{chatJsonFn:async()=>result});
 const pending=api.generateDay({dateStr:date,force:true});
 api.saveDay(date,{slots,source:'manual'});
 const before=fs.readFileSync(day);
 release({slots});
 await assert.rejects(pending,/日程/);
 assert.deepEqual(fs.readFileSync(day),before);
});
test('same length malformed external edit with restored mtime bypasses no write guard',t=>{
 const {config,api}=create(t);
 write(config,{enabled:false});
 const time=new Date('2026-01-01T00:00:00Z');
 fs.utimesSync(config,time,time);
 assert.equal(api.getConfig().enabled,false);
 const bad='x'.repeat(fs.statSync(config).size);
 fs.writeFileSync(config,bad);fs.utimesSync(config,time,time);
 assert.throws(()=>api.updateConfig({enabled:true}),/日程/);
 assert.equal(fs.readFileSync(config,'utf8'),bad);
});

test('console and QQ report a refused update without exposing file contents or reporting success',async t=>{
 const {handleAgySchedule}=await import('../.runtime-ts/src/v5/workspace-settings.js');
 const {createAdminLegacyAndPokeHandlers}=await import('../.runtime-ts/src/bridge/admin-legacy-and-poke.js');
 const {api,config,map}=create(t);
 for(const file of [config,map])fs.writeFileSync(file,'{"private-marker":');
 const replies=[];
 const result=await handleAgySchedule({req:{method:'POST',headers:{}},ctx:{agyDailySchedule:api},
  url:new URL('http://localhost/api/agy-schedule/config'),readBody:async()=>({config:{enabled:true}}),
  sendJson(body,code){replies.push({body,code})}});
 assert.equal(result,true);
 assert.equal(replies.length,1);
 assert.equal(replies[0].code,409);
 assert.equal(replies[0].body.ok,false);
 assert.match(replies[0].body.error,/日程/);
 const sent=[];
 const empty=()=>({});
 const {handleAdminSlashCommand}=createAdminLegacyAndPokeHandlers({agyDailySchedule:api,getApi:empty,getState:empty,getSocial:empty,getSocialV2:empty,sendToQQ:async(_,reply)=>sent.push(reply)});
 for(const plainContent of ['/life on','/life off']){
  assert.equal(await handleAdminSlashCommand({isOwner:true,plainContent,key:'qq:private:101'}),true);
 }
 assert.equal(sent.length,2);
 for(const msg of sent)assert.match(msg,/未保存/);
 assert.doesNotMatch(JSON.stringify([replies,sent]),/private-marker|safe-day-/);
 for(const file of [config,map])assert.equal(fs.readFileSync(file,'utf8'),'{"private-marker":');
});
