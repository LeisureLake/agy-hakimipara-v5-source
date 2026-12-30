import {handleRuntimeMode} from '../.runtime-ts/src/v5/admin-restart.js';
import {createRouteState} from '../.runtime-ts/src/v5/routes-extensions-and-stickers-services.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {atomicWriteJson,readJsonSafe} from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import {createAdminModelCommandHandler} from '../.runtime-ts/src/admin-model-command.js';
import {createBotPermissionsManager} from '../.runtime-ts/src/bot-permissions.js';
import {createAuditAndToolLogManager} from '../.runtime-ts/src/bridge/audit-and-tool-log.js';
import {botConfigStore} from '../.runtime-ts/src/bot-credentials.js';

function fixture(t){
 const root=fs.mkdtempSync(join(tmpdir(),'inject101-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:4}));
 const readConfigObject=f=>JSON.parse(fs.readFileSync(f,'utf8'));
 const options={ROOT:root,stateDir:root,atomicWriteJson,readConfigObject};
 const cfg={dsh:{model:'fixture',reasoningEffort:'low'}};
 const model=createAdminModelCommandHandler({...options,getCfg:()=>cfg});
 const ext=createRouteState({...options,cfg:{socialV2:{}}},async()=>({}));
 const perms=createBotPermissionsManager(options);
 const feedback=createAuditAndToolLogManager({...options,feedbackFile:join(root,'feedback.json'),readJsonSafe,
  createCappedLogger:()=>()=>{},redactSensitiveText:s=>s.replace('secret','***')});
 const store=botConfigStore({...options,botEntry(){throw Error('disabled')}});
 const bot=join(root,'telegram-bot.json');
 return {cfg,perms,root,feedback,store,bot,model,readConfigObject,operations:{
  'lite':()=>handleRuntimeMode({...options,req:{headers:{},method:'POST'},readBody:async()=>({liteRuntime:true}),sendJson:r=>assert.ok(r.ok)}),
  'scheduler':()=>ext.persistSchedulerSettings({enabled:true,allowedExtensions:['fixture']}),
  'sticker':()=>ext.persistDisabledPacks(['fixture']),
  'config.json':()=>model('/model effort high'),
  'bot-permissions.json':()=> (perms.updateConfig.async??perms.updateConfig)({limits:{maxImagesPerTurn:3}}),
  'feedback.json':()=> (feedback.appendFeedbackEntry.async??feedback.appendFeedbackEntry)({message:'secret'}),
  'telegram-bot.json':()=> (store.save.async??store.save)(bot,store.load(bot,'telegram')),
 }};
}
for(const name of ['lite','scheduler','sticker','config.json','bot-permissions.json','feedback.json','telegram-bot.json']){
 test(name+' injected writer retries off the event loop and confirms committed data',async t=>{
  const {root,operations,readConfigObject}=fixture(t);
  const fileName=name.endsWith('.json')?name:'config.json';
  const file=join(root,fileName);
  fs.writeFileSync(file,name==='feedback.json'?'[]':'{"unknown":1}');
  const counts={sync:[0,0],async:[0,0]};
  for(const [key,api,r,w] of [['sync',fs,'renameSync','writeFileSync'],['async',fs.promises,'rename','writeFile']]){
   const move=api[r].bind(api),write=api[w].bind(api);
   t.mock.method(api,r,(from,to)=>{if(to!==file)return move(from,to);counts[key][0]++;throw Object.assign(Error('busy'),{code:'EBUSY'})});
   t.mock.method(api,w,(target,...rest)=>{
     if(target===file&&++counts[key][1]<3)throw Object.assign(Error('busy'),{code:'EBUSY'});
     return write(target,...rest);
   });
  }
  const start=performance.now();
  let first;
  const tick=setTimeout(()=>{first=performance.now()-start},5);
  try{await operations[name]()}finally{clearTimeout(tick)}
  const disk=readConfigObject(file);
  console.log(JSON.stringify({name,ms:performance.now()-start,first:first??null,counts}));
  if(name==='lite')assert.equal(disk.liteRuntime,true);
  if(name==='scheduler')assert.equal(disk.extensions.scheduler.enabled,true);
  if(name==='sticker')assert.deepEqual(disk.socialV2.sticker.disabledPacks,['fixture']);
  if(name==='config.json'){assert.equal(disk.unknown,1);assert.equal(disk.dsh.reasoningEffort,'high')}
  if(name==='feedback.json')assert.equal(disk[0].message,'***');
  if(name==='telegram-bot.json')assert.equal(disk.tokenStored,false);
  if(name==='bot-permissions.json')assert.equal(disk.limits.maxImagesPerTurn,3);
  assert.deepEqual(counts,{sync:[0,0],async:[4,3]});
  assert.ok(first>0);
  assert.deepEqual(fs.readdirSync(root),[fileName]);
 });
}
