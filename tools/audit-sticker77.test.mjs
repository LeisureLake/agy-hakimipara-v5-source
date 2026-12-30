import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStickerLibraryRuntime } from '../.runtime-ts/src/bridge/sticker-library-runtime.js';
import { buildStickerPackTarGzSync, installOfficialStickerPack, clearOfficialStickerCatalogCache } from '../.runtime-ts/src/sticker-pack-store.js';

function sandbox(t) {
  const dir=fs.mkdtempSync(join(tmpdir(),'stickers77-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const builtinStickersDir=join(dir,'builtin'), userStickersDir=join(dir,'user');
  fs.mkdirSync(builtinStickersDir);
  fs.mkdirSync(userStickersDir);
  const runtime=createStickerLibraryRuntime({cfg:{},builtinStickersDir,userStickersDir,maxMediaBytes:64});
  return {userStickersDir,builtinStickersDir,runtime};
}

test('parallel local reads share one async read, respect user overrides and release failed reads',async t=>{
  const {userStickersDir,builtinStickersDir,runtime}=sandbox(t);
  const read=()=>runtime.readStickerImageBuffer({url:'local://face.png'});
  await assert.rejects(read(),/不存在/);
  await fs.promises.writeFile(join(builtinStickersDir,'face.png'),'builtin');
  const reads=t.mock.method(fs.promises,'readFile');
  for(const method of ['statSync','existsSync','readFileSync']) {
    t.mock.method(fs,method,()=>assert.fail(method));
  }
  const results=await Promise.all(Array.from({length:24},read));
  assert.ok(results.every(r=>r.buffer.toString()==='builtin'));
  assert.equal(reads.mock.callCount(),1);
  assert.equal((await read()).fromCache,true);
  const user=join(userStickersDir,'face.png');
  await fs.promises.writeFile(user,'override');
  assert.equal((await read()).buffer.toString(),'override');
  await fs.promises.writeFile(user,Buffer.alloc(65));
  await assert.rejects(read(),/过大/);
  await fs.promises.unlink(user);
  assert.equal((await read()).buffer.toString(),'builtin');
  await assert.rejects(runtime.readStickerImageBuffer({url:'local://../face.png'}),/拒绝/);
  t.mock.restoreAll();
});

function pack(t) {
  clearOfficialStickerCatalogCache();
  t.after(clearOfficialStickerCatalogCache);
  const {userStickersDir,builtinStickersDir}=sandbox(t);
  const packId='gemini-neko';
  const target=join(userStickersDir,packId);
  fs.mkdirSync(target);
  fs.writeFileSync(join(target,'old'),'saved');
  fs.writeFileSync(join(builtinStickersDir,'face.gif'),'GIF89a000000');
  fs.writeFileSync(join(builtinStickersDir,'pack-meta.json'),'{"version":"4.0.0"}');
  const built=buildStickerPackTarGzSync(builtinStickersDir,packId);
  const catalog={packs:[{id:packId,name:'fixture',version:'4.0.0',count:1,
    archivePath:'packs/gemini-neko.tar.gz',archiveBytes:built.archiveBytes,sha256:built.sha256}]};
  const fetchImpl=async url=>url.includes('catalog.json')?Response.json(catalog):new Response(built.buffer);
  const install=()=>installOfficialStickerPack({packId,userStickersDir,repo:'fixture/fixture',fetchImpl});
  return {install,userStickersDir,target,built};
}

test('concurrent installs publish whole packs and clean staging and backups',async t=>{
  const {install,target,userStickersDir,built}=pack(t);
  const results=await Promise.all([install(),install()]);
  for(const r of results) {
    assert.equal(r.installedCount,1);
    assert.equal(r.bytesOnDisk,built.rawBytes);
    assert.equal(r.version,'4.0.0');
  }
  assert.deepEqual(fs.readdirSync(userStickersDir),['gemini-neko']);
  assert.deepEqual(fs.readdirSync(target).sort(),['face.gif','pack-meta.json']);
});

test('failed publication restores the exact previous directory',async t=>{
  const {install,target,userStickersDir}=pack(t);
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(src,dst)=>{
    if (dst===target && src.endsWith('extracted')) throw new Error('publication failed');
    return rename(src,dst);
  });
  await assert.rejects(install(),/publication failed/);
  assert.deepEqual(fs.readdirSync(userStickersDir),['gemini-neko']);
  assert.equal(fs.readFileSync(join(target,'old'),'utf8'),'saved');
});
