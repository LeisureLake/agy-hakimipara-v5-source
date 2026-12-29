// Public business operations against isolated state. No contact with live services.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import fs from 'node:fs/promises';
import {createTokenLedger} from '../.runtime-ts/src/token-ledger.js';
import {createQzoneBrowseHistory} from '../.runtime-ts/src/qzone-browse-history.js';
import {lookupLocalVideoCacheByMessage,saveLocalVideoWatchNote} from '../.runtime-ts/src/v5/video-cache.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {ensureRuntimeInitialized, createRuntimeConfig} from '../.runtime-ts/src/runtime-paths.js';
import {inspectBotAgyHomeCredentials} from '../.runtime-ts/src/agy/bot-home-isolation.js';
import {discoverLocalFfmpegBinary} from '../.runtime-ts/src/v5/voice-ffmpeg.js';

async function scratch(t){
 const root=await fs.mkdtemp(join(tmpdir(),'io88-storage-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:3}));
 return root;
}
test('cold runtime, custom port, current configuration and interrupted upgrade',async t=>{
 const root=await scratch(t);
 ensureRuntimeInitialized(root);
 const cfg=join(root,'config.json');
 const current=JSON.parse(await fs.readFile(cfg,'utf8'));
 current.consolePort=22334;
 current.ownerQQ=900001;
 await fs.writeFile(cfg,JSON.stringify(current));
 ensureRuntimeInitialized(root);
 const rt=createRuntimeConfig(root);
 assert.equal(rt.agentApiBase(),'http://127.0.0.1:22334');
 assert.ok(rt.getAccess().allowPrivate.includes('900001'));
 await fs.mkdir(join(root,'.hakimi-import-pending'));
 assert.throws(()=>ensureRuntimeInitialized(root),/迁移/);
});
test('empty bot profile cannot be mistaken for a logged-in desktop',async t=>{
 const root=await scratch(t);
 const isolated=join(root,'empty');
 assert.equal(inspectBotAgyHomeCredentials(isolated).exists,false);
 await fs.mkdir(join(isolated,'.gemini'),{recursive:true});
 const status=inspectBotAgyHomeCredentials(isolated);
 assert.equal(status.hasCredentials,false);
 assert.equal(status.requiresInteractiveLogin,true);
});
test('ledger restart, compact, reset, and second restart do not revive totals',async t=>{
 const file=join(await scratch(t),'ledger.jsonl');
 const ledger=createTokenLedger({file});
 const sessionId='fixture-session';
 assert.ok(ledger.ingestBaseline({sessionId,projection:{asOfSeq:1,tokenUsage:{inputTokens:10,outputTokens:3}}}));
 ledger.compact();
 const next=createTokenLedger({file});
 assert.ok(next.hasSession(sessionId));
 next.reset();
 assert.equal(createTokenLedger({file}).hasSession(sessionId),false);
});
test('qzone patrol history survives process reload, but clearing invalidates outstanding appends',async t=>{
 const stateDir=await scratch(t);
 const first=createQzoneBrowseHistory({stateDir});
 const event={summary:{inspected:1},items:[{text:'synthetic post'}]};
 const id=first.append(event);
 const next=createQzoneBrowseHistory({stateDir});
 assert.equal(next.list().total,1);
 assert.equal(next.detail(id).runId,id);
 const generation=next.generation;
 next.clear();
 assert.equal(next.append(event,generation),null);
 assert.equal(createQzoneBrowseHistory({stateDir}).list().total,0);
});
test('video watch notes survive cache maintenance and do not cross session boundaries',async t=>{
 const stateDir=await scratch(t);
 const nowMs=Date.now();
 const filePath=join(stateDir,'vid_0123456789abcdef.mp4');
 await fs.writeFile(filePath,'placeholder');
 const request={stateDir,sessionKey:'qq:group:100',messageId:'1',nowMs};
 const entry={createdAt:nowMs,lastWatchedAt:nowMs,bytes:11,durationSec:10,clipMode:'full',filePath,
   fileExpiresAt:nowMs+5000,expiresAt:nowMs+20000,noteExpiresAt:nowMs+20000};
 await fs.writeFile(join(stateDir,'local-video-cache.json'),JSON.stringify({
  version:1,entries:{sample:entry},messageIndex:{'qq:group:100#1':['sample']}}));
 assert.equal(lookupLocalVideoCacheByMessage({...request,sessionKey:'qq:group:101'}),null);
 saveLocalVideoWatchNote({...request,videoKey:'sample',note:'demo note'});
 assert.ok(lookupLocalVideoCacheByMessage(request));
 assert.ok(lookupLocalVideoCacheByMessage({...request,nowMs:nowMs+6000}));
 await assert.rejects(fs.stat(filePath),{code:'ENOENT'});
});
test('catalog starts offline and rejects corrupt local indexes without network fallback',async t=>{
 const stateDir=await scratch(t);
 const extensionsDir=join(stateDir,'extensions');
 await fs.mkdir(extensionsDir);
 const file=join(stateDir,'index.json');
 let requests=0;
 const market=createExtensionMarket({
  extensionManager:{stateDir,extensionsDir,list:()=>[]},
  localCatalogDir:stateDir,getConfig:()=>({extensions:{market:{sourceMode:'local'}}}),
  fetcher:async()=>{requests++;throw Error('not permitted')}
 });
 await fs.writeFile(file,'{"schema":1,"modules":[]}');
 assert.equal((await market.list({force:true})).sourceInfo.origin,'local');
 await fs.writeFile(file,'{"schema":999}');
 await assert.rejects(market.list({force:true}),/schema/);
 assert.equal(requests,0);
});
test('ffmpeg discovery uses explicitly selected local media installation and supports nested binaries',async t=>{
 const home=await scratch(t);
 const directory=join(home,'imageio_ffmpeg','binaries');
 await fs.mkdir(directory,{recursive:true});
 const candidate=join(directory,'ffmpeg-win-x86_64-v6.1.exe');
 await fs.writeFile(candidate,'synthetic: never executed');
 const options={env:{HOME:home},homeDir:home,includeDriveScan:false,platform:process.platform};
 const direct=discoverLocalFfmpegBinary({...options,extraRoots:[candidate]});
 assert.equal(direct.path,candidate);
 const result=discoverLocalFfmpegBinary({...options,extraRoots:[home,candidate]});
 assert.equal(result.path,candidate);
 assert.equal(result.via,'whale-bundled');
});
