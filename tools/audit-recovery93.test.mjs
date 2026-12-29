import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {findPersistedUiBgFile,atomicWriteBinaryFile} from '../.runtime-ts/src/v5/ui-preferences.js';
import {createNcmTogetherManager} from '../.runtime-ts/src/ncm-together.js';
import {buildCrossPetArtTarGzSync} from '../.runtime-ts/src/pet-art-store.js';
import {installOfficialStickerPack,buildStickerPackTarGzSync} from '../.runtime-ts/src/sticker-pack-store.js';
import {requireUpdateChannel} from '../.runtime-ts/src/v5/update-base.js';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a2sAAAAASUVORK5CYII=','base64');
function temp(t){
 const dir=fs.mkdtempSync(join(tmpdir(),'recover93-'));
 t.after(()=>fs.promises.rm(dir,{recursive:true,force:true,maxRetries:3}));
 return dir;
}
test('legacy UI binary writes clean up abandoned staging files',t=>{
 const dir=temp(t),file=join(dir,'ui-custom-bg.png');
 atomicWriteBinaryFile(file,png);
 assert.equal(findPersistedUiBgFile(dir).bytes,png.length);
 const lock=t.mock.method(fs,'renameSync',()=>{throw Error('busy')});
 assert.throws(()=>atomicWriteBinaryFile(join(dir,'other.png'),png),/busy/);
 assert.deepEqual(fs.readdirSync(dir),['ui-custom-bg.png']);
 lock.mock.restore();
 const fault=t.mock.method(fs,'renameSync',()=>{fault.mock.restore();throw Error('transient')});
 atomicWriteBinaryFile(join(dir,'retry.png'),png);
 assert.deepEqual(fs.readFileSync(join(dir,'retry.png')),png);
});
test('desktop art includes optional logo and legacy update guard rejects nonempty target',t=>{
 const dir=temp(t),src=temp(t),logoPath=join(dir,'logo.png');
 fs.writeFileSync(logoPath,png);
 fs.writeFileSync(join(src,'idle.webp'),'RIFF____WEBP');
 assert.equal(buildCrossPetArtTarGzSync(src,{logoPath}).webpCount,1);
 fs.writeFileSync(join(dir,'package.json'),JSON.stringify({name:'agy-hakimipara',version:'5.0.0-beta.1'}));
 assert.throws(()=>requireUpdateChannel(dir,src,''),/目标目录/);
});
test('synthetic offline player signs out and reloads an empty account',t=>{
 const stateFile=join(temp(t),'state','app.json');
 const options={stateFile,getConfig:()=>({enabled:false}),fetchImpl:()=>assert.fail('offline')};
 assert.equal(createNcmTogetherManager(options).logoutAccount().ok,true);
 assert.equal(createNcmTogetherManager(options).getState().account,null);
 assert.deepEqual(fs.readdirSync(join(stateFile,'..')),['app.json']);
});
test('actual sticker rollback restores the previous directory after failed swap',async t=>{
 const root=temp(t),src=temp(t),packId='audit-test',target=join(root,packId);
 fs.mkdirSync(target);
 fs.writeFileSync(join(target,'previous'),'original');
 fs.writeFileSync(join(src,'sample.png'),png);
 const pack=buildStickerPackTarGzSync(src,packId);
 const opts={packId,userStickersDir:root,codeRoot:root,repo:'offline/synthetic',
   fetchImpl:async url=>url.includes('catalog.json')?Response.json({packs:[{id:packId,count:1,sha256:pack.sha256}]}):new Response(pack.buffer)};
 const rename=fs.renameSync;
 const fault=t.mock.method(fs,'renameSync',(from,to)=>{
   if(basename(from)==='extracted' && to===target){
     fault.mock.restore();
     throw Error('failed swap');
   }
   return rename(from,to);
 });
 await assert.rejects(installOfficialStickerPack(opts),/failed swap/);
 assert.equal(fs.readFileSync(join(target,'previous'),'utf8'),'original');
});
