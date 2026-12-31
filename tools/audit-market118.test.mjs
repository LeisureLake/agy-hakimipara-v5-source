import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExtensionManager,extensionHostControls} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {tryVideo,tryIdiom} from '../.runtime-ts/src/bridge/v5-incoming-commands.js';
import {packOfficial} from './pack-official118.mjs';

const idiom='idiom-analyzer',video='video-extractor';
const config={socialV2:{idiomAnalyzer:{enabled:true,enableOnlineLookup:false,replyPrefix:'示例'},tools:{sendExtractedVideo:true}}};
async function query(extensionManager,id,extract){
  const calls=[];
  const plainContent=id===idiom?'/成语 画蛇添足':'.提取视频 https://b23.tv/demo?private=token';
  const input={plainContent,textContent:plainContent,quotedMetaList:[],replySegIds:[],st:{},cfg:config,
    sender:'private-canary',ticket:{},event:{user_id:123},key:'qq:group:1001',incomingChannel:'qq'};
  const runtime={extensionManager,appendActivity:()=>{},STATE_DIR:'not-used',
    prepareDirectReply:()=>({send:async text=>{calls.push(text);return true;},commit:()=>{}}),
    sendExtractedVideoV2:async (key,file,meta)=>calls.push(meta.caption)};
  const done=id===idiom?await tryIdiom(runtime,input):await tryVideo(runtime,input,extract??(async()=>({platform:'测试',title:'标题',filePath:'example.mp4'})));
  assert.equal(done,true);
  return calls;
}
async function setup(t,sandbox){
  const stateDir=await mkdtemp(join(tmpdir(),'market118-')),extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  let manager,market;
  t.after(async()=>{await manager?.close();await rm(stateDir,{recursive:true,force:true,maxRetries:4})});
  async function start(){
    await manager?.close();
    manager=createExtensionManager({stateDir,extensionsDir,sandbox});
    await manager.init();
    market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-rc.2',fetcher:async()=>{throw Error('offline')}});
  }
  async function install(id,version){
    const {bytes}=await packOfficial(id,version);
    const args={zipBase64:bytes.toString('base64'),fileName:id+'.zip'};
    let result=await market.installLocal(args);
    if(result.needOverwrite)result=await market.installLocal(args,{approvalId:result.approvalId,overwrite:true});
    assert.equal(result.ok,true,result.error);
    await manager.reload();
    assert.equal(manager.list().find(x=>x.id===id)?.version,version??'1.0.0');
  }
  function grant(id,enabled=true){
    const item=manager.list().find(x=>x.id===id);
    assert.ok(item?.fingerprint);
    return extensionHostControls(manager).setHostAccess(id,enabled?['policy']:[],item.fingerprint);
  }
  await start();
  return {start,install,grant,get m(){return manager},remove:id=>market.remove(id,{allowLocal:true})};
}
for(const sandbox of [true,false])test('store ZIP takes over only after consent, updates and uninstalls independently, sandbox='+sandbox,async t=>{
  const app=await setup(t,sandbox);
  const original=structuredClone(config);
  const oldIdiom=await query(app.m,idiom),oldVideo=await query(app.m,video);
  assert.match(oldIdiom[0],/【释义】/);
  assert.deepEqual(oldVideo,['🎬 测试视频：标题']);
  for(const id of [idiom,video]){
    await app.install(id);
    assert.equal((await app.grant(id)).ok,true);
    assert.deepEqual(await query(app.m,id),id===idiom?oldIdiom:oldVideo);
    assert.equal((await app.m.updateConfig(id,{compact:true})).ok,true);
  }
  await app.start();
  const compact=await query(app.m,idiom);
  assert.ok(compact[0]&&!compact[0].includes('【释义】'));
  assert.deepEqual(await query(app.m,video),['🎬 测试视频']);
  for(const id of [idiom,video]){
    const previous=app.m.list().find(x=>x.id===id).fingerprint;
    await app.install(id,'1.0.1');
    assert.equal((await extensionHostControls(app.m).setHostAccess(id,['policy'],previous)).ok,false);
    assert.deepEqual(await query(app.m,id),[]);
    assert.equal((await app.grant(id)).ok,true);
    assert.deepEqual(await query(app.m,id),id===idiom?compact:['🎬 测试视频']);
    assert.equal(app.m.setEnabled(id,false).ok,true);
    assert.deepEqual(await query(app.m,id),[]);
    assert.equal(app.m.setEnabled(id,true).ok,true);
    assert.equal((await app.remove(id)).ok,true);
    await app.m.reload();
    assert.deepEqual(await query(app.m,id),[]);
    if(id===idiom)assert.deepEqual(await query(app.m,video),['🎬 测试视频']);
    await app.start();
    assert.deepEqual(await query(app.m,id),[]);
    await app.install(id);
    assert.deepEqual(await query(app.m,id),[]);
    assert.equal((await app.grant(id)).ok,true);
    assert.deepEqual(await query(app.m,id),id===idiom?compact:['🎬 测试视频']);
  }
  assert.deepEqual(config,original);
  const late=await query(app.m,video,async()=>{
    assert.equal((await app.grant(video,false)).ok,true);
    return {platform:'测试',title:'标题',filePath:'example.mp4'};
  });
  assert.deepEqual(late,[]);
});

test('uninstalling a disabled package after restart cannot restore old consent on reinstall',async t=>{
  const app=await setup(t,true);
  await app.install(idiom);
  await app.grant(idiom);
  app.m.setEnabled(idiom,false);
  await app.start();
  assert.equal((await app.remove(idiom)).ok,true);
  await app.install(idiom);
  app.m.setEnabled(idiom,true);
  await app.m.reload();
  assert.deepEqual(await query(app.m,idiom),[]);
  assert.deepEqual(app.m.list().find(x=>x.id===idiom).granted,[]);
});
