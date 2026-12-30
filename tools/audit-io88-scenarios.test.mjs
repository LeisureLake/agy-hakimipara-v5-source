// Run independent workflows, never a synthetic call to a private fs helper.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import * as lifecycle from '../.runtime-ts/src/bridge-lifecycle.js';
import {createRefImageStore} from '../.runtime-ts/src/ref-image-lib.js';
import {createTrpgLogManager} from '../.runtime-ts/src/trpg-log.js';
import {generatedPreview,recordGenerated,authorizeGeneratedImageTask,clearGeneratedImageTasksForTest} from '../.runtime-ts/src/generated-preview.js';

import {getLocalVersionInfo,resolveRepoSlug,acquireSelfUpdateLock,releaseSelfUpdateLock,isStandalonePackage} from '../.runtime-ts/src/v5/update-base.js';
import syncFs from 'node:fs';

test('version lookup and update contention retain semantics without duplicate package reads',async t=>{
 const root=await scratch(t);
 const file=path.join(root,'package.json');
 assert.equal(isStandalonePackage(root),false);
 await fs.writeFile(file,JSON.stringify({name:'agy-hakimipara',version:'5.0.0-beta.1',repository:{url:'git+https://github.com/example/offline.git'}}));
 assert.equal(isStandalonePackage(root),true);
 assert.equal(resolveRepoSlug(root),'example/offline');
 const read=t.mock.method(syncFs,'readFileSync');
 for(let i=0;i<3;i++){
  const info=getLocalVersionInfo(root);
  assert.equal(info.repo,'example/offline');
  assert.equal(info.version,'5.0.0-beta.1');
 }
 assert.equal(read.mock.calls.filter(c=>c.arguments[0]===file).length,1);
 acquireSelfUpdateLock(root);
 releaseSelfUpdateLock(root);
 releaseSelfUpdateLock(root);
 assert.equal(lifecycle.isCodeDirMutating(root),false);
});
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const session='qq:group:1001';
async function scratch(t) {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'io88-scenarios-'));
 t.after(()=>fs.rm(root,{force:true,recursive:true,maxRetries:3}));
 return root;
}
test('sidecar lifecycle, update contention, interrupted guardian publication and clean shutdown',async t=>{
 const root=await scratch(t);
 assert.equal(lifecycle.isCodeDirMutating(root),false);
 const lock=path.join(root,lifecycle.SELF_UPDATE_LOCK_FILE);
 await fs.writeFile(lock,'{');
 assert.equal(lifecycle.isCodeDirMutating(root),true);
 await fs.writeFile(lock,'{}');
 assert.equal(lifecycle.isCodeDirMutating(root),true);
 await fs.writeFile(lock,JSON.stringify({startedAt:5,pid:process.pid}));
 assert.equal(lifecycle.isCodeDirMutating(root),false);
 await fs.writeFile(path.join(root,'package.json'),'{"version":"0.0.0"}');
 const before=lifecycle.computeBridgeCodeFingerprint(root);
 await fs.writeFile(path.join(root,'package.json'),'{"version":"0.0.1"}');
 assert.notEqual(lifecycle.computeBridgeCodeFingerprint(root),before);
 assert.equal(lifecycle.writeSidecarGuardianStamp(root,{codeRoot:root,sidecarPort:8081}),true);
 assert.equal(lifecycle.readLiveSidecarGuardian(root).sidecarPort,8081);
 lifecycle.clearSidecarGuardianStamp(root,process.pid+1);
 assert.equal(lifecycle.readLiveSidecarGuardian(root).alive,true);
 lifecycle.clearSidecarGuardianStamp(root);
 assert.equal(lifecycle.readLiveSidecarGuardian(root).alive,false);
});
test('TRPG recording, restart, resume, transcript export and isolation',async t=>{
 const root=await scratch(t);
 const first=createTrpgLogManager(root);
 first.createAndStartLog(session,'synthetic');
 assert.equal(first.recordLine(session,{sender:'a',text:'test'}),true);
 assert.equal(first.recordLine('qq:group:1002',{sender:'b',text:'excluded'}),false);
 first.pauseLog(session);
 const next=createTrpgLogManager(root);
 next.resumeLog(session,'synthetic');
 assert.equal(next.recordLine(session,{sender:'a',text:'continued'}),true);
 const id=next.getActiveLog(session).id;
 next.endLog(session);
 const dump=JSON.stringify(next.exportLog(id));
 assert.match(dump,/continued/);
 assert.doesNotMatch(dump,/excluded/);
 next.deleteLog(id,session);
 assert.equal(next.listLogs(session).length,0);
});
test('reference image ingestion, editor reload and scoped generation preview',async t=>{
 const root=await scratch(t);
 const store=createRefImageStore({rootDir:root});
 const entry=store.add({name:'fixture',dataBase64:png,fileName:'sample.png',tags:['sky']});
 store.setSelf(entry.id);
 store.update(entry.id,{note:'changed'});
 const again=createRefImageStore({rootDir:root});
 assert.equal(again.getSelfEntry().id,entry.id);
 assert.equal(again.readFileBuffer(entry.id).buffer.toString('base64'),png);
 assert.equal((await again.readFileBuffer(entry.id,{async:true})).buffer.toString('base64'),png);
 again.updateStudioConfig({enabled:false});
 again.getStudioConfig({maskSecret:true});
 again.remove(entry.id);
 assert.equal(again.list().length,0);
 const dir=path.join(root,'cat-workspace'), file=path.join(dir,'test.png');
 await fs.mkdir(dir);
 await fs.writeFile(file,Buffer.from(png,'base64'));
 t.after(()=>clearGeneratedImageTasksForTest());
 authorizeGeneratedImageTask({key:session,requesterUserId:'1'});
 recordGenerated(root,session,file);
 assert.equal(generatedPreview(file,session,[],'').data,png);
 assert.throws(()=>generatedPreview(file,'qq:group:1002',[],''),/未找到/);
});
