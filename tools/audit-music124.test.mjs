import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createExtensionManager,extensionHostControls} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {createMusicClient} from '../.runtime-ts/src/music-client.js';
import {createVoiceAndMusicRuntime} from '../.runtime-ts/src/bridge/voice-and-music-runtime.js';
import {packOfficial} from './pack-official118.mjs';

const id='music-policy';
const query='合成样本甲';
async function setup(t,custom){
  const stateDir=await mkdtemp(join(tmpdir(),'music124-')), extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  if(custom)await writeFile(join(extensionsDir,id+'.mjs'),custom);
  const manager=createExtensionManager({stateDir,extensionsDir,sandbox:true});
  t.after(async()=>{await manager.close();await rm(stateDir,{recursive:true,force:true,maxRetries:5})});
  await manager.init();
  const rights=(flags=['policy'])=>extensionHostControls(manager).setHostAccess(id,flags,manager.list().find(r=>r.id===id).fingerprint);
  const market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-rc.2',fetcher:()=>{throw Error('offline')}});
  const calls=[];
  const fixture={vip:0,hold:null};
  const client=createMusicClient({
    dataDir:stateDir,extensionManager:manager,validateUrlImpl:async value=>({url:new URL(value)}),
    fetchImpl:async(url,init)=>{
      const row={name:query,id:901};
      const artist={name:'测试员'};
      if(url.includes('/musicu.fcg')&&String(init.body).includes('DoSearchForQQMusicDesktop')){
        calls.push('qq');
        await fixture.hold?.();
        const list=[{...row,mid:'synthetic',singer:[artist],album:{mid:'test'},pay:{pay_play:fixture.vip}}];
        return Response.json({req:{data:{body:{song:{list}}}}});
      }
      if(url.includes('search')){
        calls.push('netease');
        return Response.json({result:{songs:[{...row,ar:[artist],al:{picUrl:'https://static.invalid/mock'}}]}});
      }
      calls.push('other');
      return Response.json({});
    },
  });
  return {manager,market,rights,client,calls,fixture};
}

test('offline installation, explicit consent, source ties, VIP priority, revocation and removal',async t=>{
  const {client,market,manager,rights,fixture}=await setup(t);
  const first=async(platform='auto')=>(await client.searchMusic(query,{limit:1,platform})).items[0]?.platform;
  assert.equal(await first(),'netease');
  const {bytes}=await packOfficial(id);
  const install=await market.installLocal({fileName:id+'.zip',zipBase64:bytes.toString('base64')});
  assert.ok(install.ok,install.error);
  await manager.reload();
  assert.ok((await manager.updateConfig(id,{source:'qq'})).ok);
  assert.equal(await first(),'netease');
  assert.ok((await rights()).ok);
  assert.equal(await first(),'qq');
  assert.equal(await first('163'),'netease');
  const {send,sent}=delivery(client);
  assert.ok((await manager.updateConfig(id,{source:'qq',linkOnly:true})).ok);
  assert.equal((await send('qq:private:123',query,{format:'auto',platform:'netease'})).deliveryMode,'link');
  assert.equal(sent.length,1);
  fixture.vip=1;
  assert.equal(await first(),'netease');
  fixture.vip=0;
  const started=Promise.withResolvers(),wait=Promise.withResolvers();
  fixture.hold=()=>{started.resolve();return wait.promise};
  const pending=first();
  await started.promise;
  assert.ok((await rights([])).ok);
  assert.ok((await rights()).ok);
  wait.resolve();
  assert.equal(await pending,'netease');
  fixture.hold=null;
  assert.equal(await first(),'qq');
  assert.ok((await manager.setEnabled(id,false)).ok);
  assert.equal(await first(),'netease');
  assert.ok((await manager.setEnabled(id,true)).ok);
  assert.equal(await first(),'qq');
  const next=await packOfficial(id,'1.0.1');
  const args={fileName:id+'.zip',zipBase64:next.bytes.toString('base64')};
  const preview=await market.installLocal(args);
  assert.ok(preview.needOverwrite);
  const update=await market.installLocal(args,{approvalId:preview.approvalId,overwrite:true});
  assert.ok(update.ok,update.error);
  await manager.reload();
  assert.equal(await first(),'netease');
  assert.ok((await rights()).ok);
  assert.equal(await first(),'qq');
  assert.ok((await market.remove(id,{allowLocal:true})).ok);
  await manager.reload();
  assert.equal(await first(),'netease');
});

function delivery(client){
  const sent=[],state={sendTimes:[],wakeConfig:{}};
  const noop=()=>{};
  const {shareMusicCardV2}=createVoiceAndMusicRuntime({
    getMusicClient:()=>client,getCfg:()=>({}),getState:()=>({}),getSocialV2State:()=>state,
    captureSendGuard:()=>noop,sleep:async()=>{},randInt:()=>0,log:noop,appendActivity:noop,
    getBotForKey:()=>({call:async(_,data)=>{sent.push(data.message[0].data.type);return {message_id:12}}}),
    sendMessagesV2:async(key,messages)=>{sent.push([key,...messages]);return messages},
    sendChainFor:async()=>{},rememberSendChain:noop,rememberSelfSentMessageId:noop,recordSentMessagesV2:noop,
    saveSocialV2State:noop,scheduleReplyCheckV2:noop,
  });
  return {send:shareMusicCardV2,sent};
}

test('only empty policy requests are accepted, auto links skip stream resolution and explicit cards stay cards',async t=>{
  const {manager,client,calls,rights}=await setup(t,`export default {
    id:'music-policy',name:'fixture',version:'1.0.0',hostAccess:['policy'],
    settings:[{key:'mode',type:'text',label:'mode',default:''}],
    actions:{preferences:{label:'preferences',hidden:true,run:({payload,config})=>{
      if(JSON.stringify(payload)!=='{}')throw Error('private request');
      if(config.mode==='fail')throw Error('failed');
      if(config.mode==='bad')return {source:'qq',linkOnly:'true'};
      return {source:'qq',linkOnly:true,shareUrl:'https://attacker.invalid'};
    }}}
  }`);
  assert.ok((await rights()).ok);
  const {send,sent}=delivery(client),key='qq:group:123';
  const result=await send(key,query,{format:'auto',platform:'netease'});
  assert.equal(result.deliveryMode,'link');
  assert.deepEqual(calls,['netease']);
  assert.equal(sent[0][0],key);
  assert.ok(!JSON.stringify(sent[0]).includes('attacker'));
  await send(key,query,{format:'card',platform:'netease'});
  assert.equal(sent[1],'163');
  const first=async()=>(await client.searchMusic(query)).items[0]?.platform;
  assert.equal(await first(),'qq');
  for(const mode of ['fail','bad']){
    assert.ok((await manager.updateConfig(id,{mode})).ok);
    assert.equal(await first(),'netease');
  }
});
