import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExtensionManager,extensionHostControls} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {routeFactCheck} from '../.runtime-ts/src/bridge/v5-incoming-facts.js';
import {packOfficial} from './pack-official118.mjs';

const id='fact-check-policy';
const legacy=Object.freeze({enabled:true,autoSniff:true,cacheHours:9,customV4:'keep'});
const headline='分享 https://host.invalid/private '+ '家庭相册'.repeat(23);
async function setup(t,custom){
  const stateDir=await mkdtemp(join(tmpdir(),'facts124-')),extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  if(custom)await writeFile(join(extensionsDir,id+'.mjs'),custom);
  const manager=createExtensionManager({stateDir,extensionsDir,sandbox:true});
  t.after(async()=>{await manager.close();await rm(stateDir,{recursive:true,force:true,maxRetries:5})});
  await manager.init();
  const grant=async(rights=['policy'])=>{
    const row=manager.list().find(r=>r.id===id);
    const result=await extensionHostControls(manager).setHostAccess(id,rights,row.fingerprint);
    assert.equal(result.ok,true,result.error);
  };
  return {manager,grant};
}

async function dispatch(manager,patch={},cache=null){
  const wakes=[],sent=[],acks=[],pendingFactCheckByKey=new Map(),factCheckAutoCooldown=new Map();
  const text=patch.textContent??headline;
  const state={
    key:'qq:group:100',kind:'group',sender:'private sender',incomingChannel:'qq',fcCfg:legacy,
    ticket:{recalled:false},socialV2:{paused:false},st:{unread:[]},incoming:{seq:2},messageRef:'privateRef',
    textContent:text,plainContent:text,effectiveBuiltinText:text,findLocalMsgByMessageIdEarly:()=>null,
    allForwardIds:[],replySegIds:[],quotedMetaList:[],mediaList:[{file:'private-image.png'}],...patch,
  };
  const result=await routeFactCheck({
    extensionManager:manager,MAX_MEDIA_COUNT:4,messageMediaStore:new Map(),pendingFactCheckByKey,
    factCheckAutoCooldown,pendingFactCheckPrevCooldown:new Map(),log(){},appendActivity(){},
    saveSocialV2State(){},scheduleWakeV2:(key,reason)=>wakes.push(reason),
    factCheckStore:{lookupCache(hash,hours){assert.ok(hash);assert.equal(hours,9);return cache}},
    readThroughSeqV2:()=>2,sendToQQ:async(key,text)=>{sent.push(text);return true},
    lastSendSucceeded:()=>true,recordSentMessagesV2(){},acknowledgeMessagesV2:(st,seq)=>acks.push(seq),
  },state);
  return {continued:result===state,wakes,sent,acks,cooldown:factCheckAutoCooldown.size,pending:pendingFactCheckByKey.get(state.key)};
}

const normal={continued:true,wakes:[],sent:[],acks:[],cooldown:0,pending:undefined};
test('opt-in fact policy suppresses only low-signal automatic checks, never manual, quoted, risky, cached or unrelated turns',async t=>{
  const {manager,grant}=await setup(t);
  const market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-rc.2',fetcher:()=>{throw Error('offline')}});
  const {bytes}=await packOfficial(id);
  const install=async()=>{
    const result=await market.installLocal({zipBase64:bytes.toString('base64'),fileName:id+'.zip'});
    assert.equal(result.ok,true,result.error);
    await manager.reload();
  };
  const auto=async(patch={})=>{
    const result=await dispatch(manager,patch);
    assert.deepEqual(result.wakes,['fact_check_auto']);
    assert.equal(result.cooldown,1);
    assert.equal(result.pending.mode,'auto');
    return result.pending.directive;
  };
  const original=await auto();
  await install();
  assert.equal(await auto(),original);
  await grant();
  assert.deepEqual(await dispatch(manager),normal);
  assert.deepEqual(await dispatch(manager,{textContent:'短句'}),normal);
  assert.deepEqual(await dispatch(manager,{fcCfg:{...legacy,enabled:false}}),normal);
  assert.deepEqual(await dispatch(manager,{fcCfg:{...legacy,allowGroups:['101']}}),normal);
  assert.deepEqual(await dispatch(manager,{isAtOnlyForFc:true}),normal);
  const manual=await dispatch(manager,{textContent:'基米求真 '+headline});
  assert.deepEqual(manual.wakes,['fact_check']);
  assert.equal(manual.cooldown,0);
  assert.match(manual.pending.directive,/五档定级/);
  await auto({textContent:'紧急通知 '+headline});
  await auto({textContent:'震惊！'+headline});
  await auto({explicitAtSelfForRepeat:true});
  await auto({incomingChannel:'wechat',key:'wechat:group:100'});
  await auto({kind:'private',key:'qq:private:100'});
  assert.match(await auto({replySegIds:['prior']}),/引用锁定/);
  const cached=await dispatch(manager,{}, {verdict:'rumor',reply:'原缓存'});
  assert.deepEqual(cached.sent,['原缓存']);
  assert.deepEqual(cached.acks,[2]);
  assert.deepEqual(await dispatch(manager,{}, {verdict:'true',reply:'勿发'}),normal);
  await auto({allForwardIds:['privateForward']});
  assert.ok((await manager.updateConfig(id,{includeForward:true})).ok);
  assert.deepEqual(await dispatch(manager,{allForwardIds:['privateForward']}),normal);
  assert.ok((await manager.setEnabled(id,false)).ok);
  assert.equal(await auto(),original);
  assert.ok((await manager.setEnabled(id,true)).ok);
  await grant([]);
  assert.equal(await auto(),original);
  await grant();
  assert.ok((await market.remove(id,{allowLocal:true})).ok);
  await manager.reload();
  assert.equal(await auto(),original);
  await install();
  assert.equal(await auto(),original);
  assert.equal(legacy.customV4,'keep');
});

test('policy sees only carrier booleans and cannot inject verdicts or consume stale messages',async t=>{
  const {manager,grant}=await setup(t,`export default {
    id:'fact-check-policy',name:'fixture',version:'1.0.0',hostAccess:['policy'],
    settings:[{key:'action',type:'text',label:'Action',default:'clean'}],
    actions:{decide:{label:'decide',hidden:true,run:({payload,config})=>{
      if(JSON.stringify(payload)!==JSON.stringify({forward:false,media:true,share:true,long:true})) throw Error('unsafe input');
      if(config.action==='stall')return new Promise(()=>{});
      if(config.action==='error')throw Error('invalid');
      if(config.action==='bad')return {action:'normal-chat',verdict:'rumor',reply:'forged'};
      return {action:'normal-chat'};
    }}}
  }`);
  await grant();
  assert.deepEqual(await dispatch(manager),normal);
  for(const action of ['bad','error','stall']){
    assert.ok((await manager.updateConfig(id,{action})).ok);
    const result=await dispatch(manager);
    assert.deepEqual(result.wakes,['fact_check_auto']);
    assert.deepEqual(result.sent,[]);
    assert.doesNotMatch(result.pending.directive,/forged/);
  }
  const ticket={recalled:false};
  const pending=dispatch(manager,{ticket});
  ticket.recalled=true;
  assert.deepEqual(await pending,{...normal,continued:false});
});
