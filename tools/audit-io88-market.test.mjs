import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,readFile,readdir} from 'node:fs/promises';
import {readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createWallpaperCatalogManager,encodeRgbaToPng} from '../.runtime-ts/src/wallpaper-engine.js';
import {createWebWallpaperHandler} from '../.runtime-ts/src/v5/wallpaper-web.js';
import {createSoulMarketManager} from '../.runtime-ts/src/soul-market.js';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket,createZipBuffer} from '../.runtime-ts/src/extension-market.js';
import {createExtensionPublisher} from '../.runtime-ts/src/extension-publisher.js';
async function profile(t){
  const root=await mkdtemp(join(tmpdir(),'io88-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  return root;
}
const png=encodeRgbaToPng(Buffer.alloc(32*32*4,255),32,32);
const num=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const field=text=>Buffer.concat([num(text.length),Buffer.from(text)]);
const scene=video=>Buffer.concat([field('PKGV0018'),num(1),field('clip.mp4'),num(0),num(video.length),video]);
test('wallpaper catalog cold scan, web request, cached movie scene, preview and eviction',async t=>{
  const root=await profile(t);
  const cache=join(root,'state','wallpaper-cache'),local=join(root,'custom');
  const steam=join(root,'steamapps','workshop','content','431960');
  await mkdir(cache,{recursive:true});
  for(let i=0;i<26;i++)await writeFile(join(cache,'scene_'+i+'.mp4'),Buffer.alloc(8));
  await mkdir(local);
  await writeFile(join(local,'pic.png'),png);
  const movie=Buffer.concat([num(20),Buffer.from('ftypisom'),Buffer.alloc(80)]);
  for(const [type,file,bytes] of [['video','film.mp4',movie],['scene','scene.pkg',scene(movie)],['web','index.html','<html><head></head><body><img src="bg.png"></body></html>']]){
    const project=join(steam,type);
    await mkdir(project,{recursive:true});
    await writeFile(join(project,'project.json'),JSON.stringify({title:type,type,file:type==='scene'?'scene.json':file,preview:'bg.png'}));
    await writeFile(join(project,'bg.png'),png);
    await writeFile(join(project,file),bytes);
  }
  await mkdir(join(root,'prism'));
  await writeFile(join(root,'prism','config.json'),JSON.stringify({activeWallpaperId:'pic',uploadDir:local}));
  await writeFile(join(root,'steamapps','libraryfolders.vdf'),'"libraryfolders" { "0" { "path" "' + root.split('\\').join('/') + '" } }');
  const catalog=createWallpaperCatalogManager({stateDir:join(root,'state'),homeDir:root,explicitSteamRoots:[root],explicitPrismDataDir:join(root,'prism')});
  const customFolders=[local];
  const {items}=catalog.scan({force:true,customFolders});
  const find=kind=>items.find(it=>it.kind===kind);
  assert.ok(find('web'));
  assert.ok(find('scene'));
  assert.ok(find('video'));
  const get=async item=>readFile(catalog.resolveMediaTarget(item).filePath);
  assert.deepEqual(await get(find('video')),movie);
  assert.deepEqual(await get(find('scene')),movie);
  assert.deepEqual(await get(find('scene')),movie);
  assert.ok((await readdir(cache)).length<=24);
  assert.deepEqual(await readFile(catalog.resolveMediaTarget(find('video'),{slot:'preview'}).filePath),png);
  const serve=createWebWallpaperHandler({catalog,readWallpaperState:()=>({customFolders})});
  for(let i=0;i<2;i++){
    let result;
    const url=new URL('https://console.invalid/api/ui-prefs/wallpaper/web-bundle');
    url.searchParams.set('id',find('web').id);
    await serve({req:{method:'GET'},url,sendJson:value=>{result=value}});
    assert.match(result.html,/data:image\/png;base64,/);
  }
});
test('soul market avatar upload, offline adoption and repeated overwrite with snapshots',async t=>{
  const root=await profile(t),roleName='demo',roleFile=join(root,'demo.md');
  await writeFile(roleFile,'# Test\n\nAn isolated avatar example.');
  const mgr=createSoulMarketManager({
    rolesDir:root,stateDir:join(root,'state'),snapshotsDir:join(root,'snapshots'),
    listRoles:()=>[roleName],validateRoleName:name=>name,validateRoleContent:text=>text,
    readRoleContent:name=>readFileSync(join(root,name+'.md'),'utf8'),
    writeRoleContent:(name,text)=>writeFileSync(join(root,name+'.md'),text),
    fetchImpl:async()=>new Response('# Demo\n\nSynthetic local role card text for adoption. '.repeat(4),{headers:{'Content-Type':'text/plain'}}),
  });
  for(let i=0;i<2;i++){
    mgr.uploadRoleAvatar({roleName,dataBase64:png.toString('base64'),fileName:'profile.png'});
    assert.deepEqual(mgr.readRoleAvatar(roleName).buffer,png);
  }
  const options={url:'https://github.com/fixture/catalog/blob/main/demo.md',roleName,strategy:'backup_overwrite'};
  const result=await mgr.adoptCard(options);
  assert.equal(result.ok,true);
  assert.ok(mgr.loadReceipts()[roleName]);
  assert.match(await readFile(roleFile,'utf8'),/Synthetic local/);
});
const sha=data=>createHash('sha256').update(data).digest('hex');
test('offline catalog install, inspect author package from disk, cached cover and local publishing settings',async t=>{
  const root=await profile(t),extensionsDir=join(root,'extensions'),stateDir=join(root,'state');
  const id='fixture-market',version='1.0.0',icon='preview.png';
  const source=join(root,'source');
  await mkdir(extensionsDir);await mkdir(source);await mkdir(stateDir);
  const manifest={id,version,api:1,module:'daily',author:'Fixture',description:'Offline example',license:'MIT',name:'Fixture',capabilities:[],icon};
  const files=new Map([['extension.json',Buffer.from(JSON.stringify(manifest))],['index.mjs',Buffer.from('export default '+JSON.stringify(manifest))],['LICENSE',Buffer.from('MIT')],['README.md',Buffer.from('# Fixture')],[icon,png]]);
  for(const [path,bytes] of files)await writeFile(join(source,path),bytes);
  const bytes=createZipBuffer(files);
  const entry={...manifest,sha256:sha(bytes),path:id+'.zip'};
  await writeFile(join(root,entry.path),bytes);
  await writeFile(join(root,'index.json'),JSON.stringify({schema:1,modules:[entry]}));
  const manager=createExtensionManager({extensionsDir,stateDir,sandbox:true});
  const fetcher=async()=>{throw Error('offline')};
  try{
    await manager.init();
    const market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-beta.1',fetcher,localCatalogDir:root,getConfig:()=>({extensions:{market:{sourceMode:'local'}}})});
    const publish=createExtensionPublisher({extensionManager:manager,stateDir,fetcher,probeGhTokenFn:null});
    assert.equal(publish.updatePublishConfig({repo:'example/test',githubToken:'synthetic-offline-test-value'}).ok,true);
    assert.equal(publish.getPublishConfig().repo,'example/test');
    const listing=await market.list({force:true});
    assert.equal(listing.sourceInfo.origin,'local');
    const key=sha(JSON.stringify([id,version,entry.sha256,null,icon]));
    assert.deepEqual(market.getPreviewImage({source:'catalog',id,key})?.buffer,png);
    const installed=await market.install(id);
    assert.equal(installed.ok,true,installed.error);
    await manager.reload();
    await market.list({force:true});
    const disk=await market.inspectForPublish(id,{autoFix:false,persistChanges:false});
    assert.equal(disk.ok,true,disk.error);
    const copy=await market.inspectForPublish(id,{rawInput:{localPath:source},autoFix:false,persistChanges:false});
    assert.equal(copy.ok,true,copy.error);
    const single=await market.inspectForPublish(id,{rawInput:{localPath:join(source,'index.mjs')},autoFix:true,persistChanges:false});
    assert.equal(single.ok,true,single.error);
  }finally{await manager.close()}
});

import {performOnlineUpdate,markPendingConsoleMcpRefresh,consumePendingConsoleMcpRefresh} from '../.runtime-ts/src/self-updater.js';
test('standalone updater rejects a populated legacy target before transport and preserves its files',async t=>{
  const root=await profile(t), targetPluginDir=join(root,'older'),codeRoot=join(root,'candidate');
  await mkdir(codeRoot);
  await mkdir(targetPluginDir);
  await writeFile(join(codeRoot,'package.json'),JSON.stringify({name:'agy-hakimipara',version:'5.0.0-beta.1'}));
  await writeFile(join(targetPluginDir,'keep.txt'),'keep');
  await assert.rejects(performOnlineUpdate({targetPluginDir,codeRoot,repo:'fixture/offline',fetchImpl:async()=>{throw Error('offline')}}),/目标目录不是 5\.0/);
  assert.deepEqual(await readdir(targetPluginDir),['keep.txt']);
});
test('public updater handoff persists one pending refresh and consumes it exactly once after restart',async t=>{
  const dataDir=await profile(t),currentVersion='5.0.0-beta.1';
  const sent=[];
  const restart=()=>consumePendingConsoleMcpRefresh({
    dataDir,currentVersion,delayMs:1,
    discoverClientLanguageServer:async()=>({address:'offline.invalid'}),
    callClientLsRpc:async(_endpoint,method,payload)=>{sent.push([method,payload.serverName])},
  });
  assert.equal(markPendingConsoleMcpRefresh(dataDir,{version:currentVersion}),true);
  const keepAlive=setTimeout(()=>{},5000);
  try{
    const initial=await restart();
    assert.equal(initial.consumed,true);
    assert.equal(initial.refreshed,true);
    assert.equal((await restart()).consumed,false);
    assert.equal(sent.length,2);
    assert.ok(sent.every(([op])=>op.endsWith('/RefreshMcpServers')));
  }finally{clearTimeout(keepAlive)}
});
