import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {botConfigStore} from '../.runtime-ts/src/bot-credentials.js';
import {makeTempWorkspace,cleanupWorkspace} from '../.runtime-ts/src/v5/image-tools.js';
import {AgyApiClient} from '../.runtime-ts/src/agy-client.js';

test('isolated disabled bot settings, missing and unreadable config keep their own state',t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'disabled93-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:4}));
 const file=join(root,'disabled.json');
 const store=botConfigStore({
   botEntry:()=>assert.fail('disabled configuration must not access keyring'),
   readConfigObject:f=>JSON.parse(fs.readFileSync(f,'utf8')),
   atomicWriteJson:(f,obj)=>fs.writeFileSync(f,JSON.stringify(obj))
 });
 const initial=store.load(file,'telegram');
 store.save(file,{...initial,enabled:false});
 assert.equal(store.load(file,'telegram').enabled,false);
 fs.writeFileSync(file,'{');
 assert.throws(()=>store.save(file,initial));
 assert.equal(fs.readFileSync(file,'utf8'),'{');
});
test('synchronous workspace cleanup and first legacy snapshot are immediate',t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'compat93-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:4}));
 const temp=makeTempWorkspace(root);
 cleanupWorkspace(temp);
 assert.ok(!fs.existsSync(temp));
 const logs=join(root,'.gemini','antigravity','brain','sample','.system_generated','logs');
 fs.mkdirSync(logs,{recursive:true});
 fs.writeFileSync(join(logs,'transcript.jsonl'),JSON.stringify({type:'PLANNER_RESPONSE',input_tokens:100,cache_read_tokens:1200}));
 const stateFile=join(root,'sessions.json');
 fs.writeFileSync(stateFile,JSON.stringify({sessions:{sample:{conversationId:'sample'}}}));
 const api=new AgyApiClient({workspaceDir:root,homeDir:root,stateFile});
 assert.equal(api.getSessionContextStats('sample').lastPromptTokens,1300);
});

test('stale update lock, installed pack metadata and bounded media error diagnostics',async t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'recovery93-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:4}));
 const {acquireSelfUpdateLock,releaseSelfUpdateLock,SELF_UPDATE_LOCK_FILE}=await import('../.runtime-ts/src/v5/update-base.js');
 const {listOfficialStickerPacks,clearOfficialStickerCatalogCache}=await import('../.runtime-ts/src/sticker-pack-store.js');
 const {runFfmpeg}=await import('../.runtime-ts/src/v5/image-tools.js');
 const lock=join(root,SELF_UPDATE_LOCK_FILE);
 fs.writeFileSync(lock,JSON.stringify({pid:12345}));
 const alive=process.kill;
 const simulated=t.mock.method(process,'kill',function(pid,signal){
   if(pid===12345&&signal===0)throw Object.assign(new Error('fixture'),{code:'ESRCH'});
   return alive.call(this,pid,signal);
 });
 acquireSelfUpdateLock(root);
 simulated.mock.restore();
 assert.equal(JSON.parse(fs.readFileSync(lock)).pid,process.pid);
 releaseSelfUpdateLock(root);
 assert.equal(fs.existsSync(lock),false);
 const id='demo';
 fs.mkdirSync(join(root,id));
 fs.writeFileSync(join(root,id,'pack-meta.json'),'{"version":"1.0.1"}');
 fs.writeFileSync(join(root,id,'image.gif'),'GIF89a000000');
 t.after(clearOfficialStickerCatalogCache);
 const listed=await listOfficialStickerPacks({repo:'fixture/fixture',userStickersDir:root,refreshRemote:true,
  fetchImpl:async()=>Response.json({packs:[{id,version:'2.0.0',count:1}]})});
 assert.equal(listed.packs.find(p=>p.id===id)?.installedVersion,'1.0.1');
 const result=await runFfmpeg(process.execPath,['-e',"console.error('synthetic-failure');process.exitCode=1"],{errFile:join(root,'sample.log')});
 assert.equal(result.ok,false);
 assert.match(result.error,/synthetic-failure/);
});
