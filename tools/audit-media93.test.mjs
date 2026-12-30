import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const current=path.resolve('.runtime-ts');
const modules=dir=>file=>import(pathToFileURL(path.join(dir,'src',file+'.js')));
const id='gemini-neko';
const delay=220;
const png=Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a2sAAAAASUVORK5CYII=','base64'),Buffer.alloc(24*1024)]);

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'media93-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:3}));
 return root;
}
function service(root){
 const lock=new Set();
 return {readBody:async()=>({packId:id}),installingOfficialPacks:lock,
  ctx:{officialPackFetchImpl:async()=>{throw Error('offline fixture')}},cfg:{},
  USER_STICKERS_DIR:root,log(){},getStickerEntries:()=>[],persistStickerEntriesStrict(){},persistDisabledPacks(){}};
}
async function uninstall(load,ctx){
 const {postStickersOfficialPacksUninstall}=await load('v5/sticker-official-packs');
 let result;
 await postStickersOfficialPacksUninstall({...ctx,sendJson:(data,status=200)=>{result={...data,status}}});
 return result;
}
async function prepare(load,root,kind){
 if(kind==='uninstall'){
  await load('v5/sticker-official-packs');
  await fs.promises.mkdir(path.join(root,id));
  await fs.promises.writeFile(path.join(root,id,'test.png'),png);
  return ()=>uninstall(load,service(root));
 }
 const api=await load('media-normalize');
 const opts={tmpDir:root,ffmpegPath:path.join(root,'no-ffmpeg'),force:true,maxModelBytes:16384};
 return kind==='model'?()=>api.normalizeImageForModel(png,'image/png',opts):()=>api.compressImageForSticker(png,opts);
}

async function measure(t,dir,kind,baseline){
 const root=fixture(t);
 const run=await prepare(modules(dir),root,kind);
 let sync=0,asyncCalls=0,during=0,inside=false,prev=performance.now(),maxGap=0;
 const tick=()=>{const now=performance.now();maxGap=Math.max(maxGap,now-prev);prev=now;if(inside)during++};
 const timer=setInterval(tick,5);
 const match=file=>typeof file==='string'&&path.dirname(file)===root;
 const rm=fs.promises.rm,rmSync=fs.rmSync;
 t.mock.method(fs,'rmSync',(file,...rest)=>{
  if(match(file)){sync++;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delay)}
  return rmSync(file,...rest);
 });
 t.mock.method(fs.promises,'rm',async(file,...rest)=>{
  if(match(file)){asyncCalls++;inside=true;await wait(delay);inside=false}
  return rm(file,...rest);
 });
 try{
  const start=performance.now();
  const result=await run();
  tick();
  t.diagnostic(JSON.stringify({kind,baseline,sync,asyncCalls,during,maxGap,elapsedMs:performance.now()-start}));
  if(kind==='uninstall'){assert.equal(result.status,200);assert.equal(result.removedCount,1)}
  else assert.equal(typeof result.ok,'boolean');
  assert.deepEqual(await fs.promises.readdir(root),[]);
  if(baseline){assert.equal(sync,1);assert.ok(maxGap>=delay-2)}
  else {assert.equal(sync,0);assert.equal(asyncCalls,1);assert.ok(during>=5);assert.ok(maxGap<=100)}
 }finally{clearInterval(timer);t.mock.restoreAll()}
}
for(const kind of ['model','sticker','uninstall'])test('real media cleanup '+kind,async t=>{
 if(process.env.MEDIA93_BEFORE)await measure(t,process.env.MEDIA93_BEFORE,kind,true);
 await measure(t,current,kind,false);
});

test('compatibility cache synchronously evicts old content; direct uninstall remains synchronous',async t=>{
 const root=fixture(t),load=modules(current);
 const {createMediaAnalysisCache}=await load('media/compact-preview-and-budget');
 const cache=createMediaAnalysisCache({stateDir:root,maxEntries:10});
 for(let i=0;i<=10;i++) cache.set(String(i),{ok:true});
 assert.equal(cache.get('0'),null);
 assert.equal(cache.get('10').ok,true);
 const {uninstallOfficialStickerPack}=await load('sticker-pack-store');
 await fs.promises.mkdir(path.join(root,id));
 assert.equal(uninstallOfficialStickerPack({packId:id,userStickersDir:root}).ok,true);
 assert.ok(!fs.existsSync(path.join(root,id)));
});

test('slow uninstall protects later installs and rejects concurrent unloads',async t=>{
 const root=fixture(t),ctx=service(root),load=modules(current);
 const pack=path.join(root,id);
 fs.mkdirSync(pack);
 fs.writeFileSync(path.join(pack,'old.png'),png);
 const rm=fs.promises.rm;
 const retiring=Promise.withResolvers(),resume=Promise.withResolvers();
 const hook=t.mock.method(fs.promises,'rm',async(file,...args)=>{
  retiring.resolve(file);
  await resume.promise;
  return rm(file,...args);
 });
 const pending=uninstall(load,ctx);
 try{
  const retired=await Promise.race([retiring.promise,pending.then(()=>assert.fail('did not wait for removal'))]);
  assert.equal(path.dirname(retired),root);
  assert.match(path.basename(retired),/^\.hakimi-install-retired-/);
  assert.equal(fs.existsSync(pack),false);
  assert.equal((await uninstall(load,ctx)).status,409);
  fs.mkdirSync(pack);
  fs.writeFileSync(path.join(pack,'new.png'),png);
 }finally{resume.resolve();hook.mock.restore()}
 assert.equal((await pending).status,200);
 assert.deepEqual(fs.readdirSync(pack),['new.png']);
 assert.equal(ctx.installingOfficialPacks.size,0);
});

test('index failure leaves the pack intact, removal failure reports and releases the lock',async t=>{
 const root=fixture(t),ctx=service(root),load=modules(current);
 const pack=path.join(root,id);
 fs.mkdirSync(pack);
 fs.writeFileSync(path.join(pack,'old.png'),png);
 const failed=await uninstall(load,{...ctx,persistStickerEntriesStrict(){throw Error('read-only index')}});
 assert.equal(failed.status,500);
 assert.deepEqual(fs.readdirSync(pack),['old.png']);
 const hook=t.mock.method(fs.promises,'rm',async()=>{throw Object.assign(Error('busy'),{code:'EBUSY'})});
 try{
  const busy=await uninstall(load,ctx);
  assert.equal(busy.status,500);
  assert.equal(ctx.installingOfficialPacks.size,0);
  assert.match(fs.readdirSync(root)[0],/^\.hakimi-install-retired-/);
 }finally{hook.mock.restore()}
});
