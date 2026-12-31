import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExtensionManager,extensionHostControls} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {postSocialV2CollectSticker} from '../.runtime-ts/src/v5/sticker-delivery.js';
import {createCollectionStore} from '../.runtime-ts/src/bridge/v5-sticker-collection-store.js';
import {createWakeMediaHints} from '../.runtime-ts/src/bridge/v5-wake-media-hints.js';
import {packOfficial} from './pack-official118.mjs';

const id='sticker-learning';
async function setup(t){
  const stateDir=await mkdtemp(join(tmpdir(),'sticker124-'));
  const extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  const start=()=>createExtensionManager({stateDir,extensionsDir,sandbox:true});
  let manager=start();
  t.after(async()=>{await manager.close();await rm(stateDir,{recursive:true,force:true,maxRetries:4});});
  await manager.init();
  const market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-rc.2',fetcher:()=>{throw Error('offline');}});
  const installed=()=>manager.list().find(p=>p.id===id);
  const grant=async(rights=['policy'])=>{
    assert.ok((await extensionHostControls(manager).setHostAccess(id,rights,installed().fingerprint)).ok);
  };
  const install=async()=>{
    const {bytes}=await packOfficial(id);
    const result=await market.installLocal({zipBase64:bytes.toString('base64'),fileName:id+'.zip'});
    assert.ok(result.ok,result.error);
    await manager.reload();
  };
  const st={stickerCollectTimes:[]};
  const collect={enabled:true};
  const calls=[];
  const ctx={extensionManager:manager,cfg:{socialV2:{sticker:{enabled:true,collect}}},
    stickerEnabled:()=>true,agentTokenOk:()=>true,v2SessionAllowed:()=>true,v2ToolEnabled:()=>true,
    getSocialV2State:()=>st,saveSocialV2State(){},log(){},appendActivity(){},
    collectStickerV2:async(key,opts)=>{calls.push({key,opts});return {emojiId:'synthetic'};}};
  const submit=async(body={})=>{
    let receipt;
    await postSocialV2CollectSticker({ctx,req:{headers:{'x-agent-token':'fixture'}},
      readBody:async()=>({key:'qq:group:42',messageId:'101',remark:'fixture',...body}),
      sendJson:(data,status=200)=>{receipt={...data,status};}});
    return receipt;
  };
  const restart=async()=>{await manager.close();manager=start();await manager.init();ctx.extensionManager=manager;};
  return {manager,grant,install,submit,calls,market,restart,ctx,collect,st};
}
function hint(ctx,key){
  const build=createWakeMediaHints({...ctx,refImageStore:{getStudioConfig:()=>({}),matchByText:()=>[]},
    v2ToolEnabled:k=>k==='collectSticker',getVisibleStickerEntries:()=>[],getStickerEntries:()=>[],
    agyDailySchedule:{getActiveStudioLinkText:()=>''}},()=>false,()=>({isAgyNativeStudio:false}));
  const st={unread:[{messageId:'101',userId:'41',plain:'[图片]'}],recentMessages:[]};
  return build({key,reason:'atMention',st,scopedSt:st,onDemandActive:true,contextQuery:'[图片]',triggerUserId:'41'}).collectStickerHintLine;
}
test('offline sticker rules narrow AI collections, preserve quotas and stop on revocation across restart',async t=>{
  const {manager,grant,install,submit,calls,market,restart,ctx,collect,st}=await setup(t);
  const pm={key:'qq:private:42',imageUrl:'https://example.invalid/img'};
  assert.equal((await submit(pm)).status,200);
  await install();
  assert.equal((await submit(pm)).status,200,'no silent opt-in');
  await grant();
  assert.ok((await manager.updateConfig(id,{groupsOnly:true,messageOnly:true,requireRemark:true})).ok);
  const old=st.stickerCollectTimes.slice();
  for(const denied of [pm,{key:'wechat:private:42'},{key:'private:42'},{imageUrl:pm.imageUrl},
    {fallbackUrl:pm.imageUrl},{remark:'  '},{remark:{}}])assert.equal((await submit(denied)).status,403);
  assert.deepEqual(st.stickerCollectTimes,old);
  assert.equal(calls.length,2);
  assert.equal(hint(ctx,pm.key),'');
  assert.match(hint(ctx,'qq:group:42'),/qq_collect_sticker/);
  collect.enabled=false;
  assert.equal(hint(ctx,'qq:group:42'),'');
  assert.equal((await submit()).status,403);
  collect.enabled=true;
  collect.maxPerMinute=2;
  assert.equal((await submit()).status,429);
  collect.maxPerMinute=3;
  assert.equal((await submit()).status,200);
  collect.maxPerMinute=0;
  manager.setEnabled(id,false);
  assert.equal((await submit()).status,403);
  assert.equal(hint(ctx,'qq:group:42'),'');
  manager.setEnabled(id,true);
  await grant([]);
  assert.equal((await submit()).status,403);
  assert.ok((await market.remove(id,{allowLocal:true})).ok);
  await manager.reload();
  assert.equal((await submit()).status,403);
  await restart();
  assert.equal((await submit()).status,403);
});
test('revocation during collection stops an uncommitted upload or local fallback and returns the quota',async t=>{
  const {manager,grant,install,submit,ctx,st}=await setup(t);
  await install();
  await grant();
  const writes=[];
  const store=createCollectionStore({getStickerEntries:()=>[],getStickerPrivacyScope:()=>'',log(){},
    importStickerBatch:()=>{writes.push('local');throw Error('unexpected local write');}});
  const bot={isConnected:true,request:async()=>{writes.push('gateway');manager.setEnabled(id,false);return {status:'failed'};}};
  let cancelFirst=true;
  ctx.collectStickerV2=async(key,opts)=>{
    if(cancelFirst)manager.setEnabled(id,false);
    return store({key,opts,cfg:{},bot,comp:{buffer:Buffer.from('synthetic')},collectionScope:key});
  };
  assert.equal((await submit()).ok,false);
  assert.deepEqual(writes,[]);
  assert.deepEqual(st.stickerCollectTimes,[]);
  manager.setEnabled(id,true);
  cancelFirst=false;
  assert.equal((await submit()).ok,false);
  assert.deepEqual(writes,['gateway']);
  assert.deepEqual(st.stickerCollectTimes,[]);
});

test('disabled plugin on cold start and tightened rules during image work cannot admit AI collections',async t=>{
  const {manager,grant,install,submit,restart,ctx,st}=await setup(t);
  await install();
  await grant();
  let committed=false;
  ctx.collectStickerV2=async(key,opts)=>{
    assert.ok((await manager.updateConfig(id,{requireRemark:true})).ok);
    opts.checkLearning();
    committed=true;
    return {emojiId:'synthetic'};
  };
  assert.equal((await submit({remark:''})).ok,false);
  assert.equal(committed,false);
  assert.deepEqual(st.stickerCollectTimes,[]);
  manager.setEnabled(id,false);
  await restart();
  assert.equal((await submit()).status,403);
});
