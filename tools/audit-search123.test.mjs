import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExtensionManager,extensionHostControls} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {createSlangLookup,createRankedWebLookup} from '../.runtime-ts/src/bridge/v5-mux-lookup.js';
import {packOfficial} from './pack-official118.mjs';

const id='search-ranking';
const items=[
  {url:'https://a.invalid/private?user=1',title:'private A'},
  {url:'https://a.invalid/2',title:'private B',snippet:'PRIVATE_TEXT'},
  {url:'https://b.invalid/1',title:'private C'},
  {title:'private D',snippet:'PRIVATE_TEXT'},
].map(Object.freeze);
const cached=Object.freeze({ok:true,provider:'mock',query:'private',matchedTier:'entity_only',results:Object.freeze(items)});
const cfg=Object.freeze({workspaceTitle:'private persona',wechat:{selfName:'private name'},rootDir:'private root'});
const opts={mode:'web',maxResults:4};
const lookup=(manager,query=async()=>cached)=>createRankedWebLookup(manager,()=>cfg,query);
async function setup(t,custom){
  const stateDir=await mkdtemp(join(tmpdir(),'search123-')),extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  if(custom)await writeFile(join(extensionsDir,id+'.mjs'),custom);
  const manager=createExtensionManager({stateDir,extensionsDir,sandbox:true});
  t.after(async()=>{await manager.close();await rm(stateDir,{recursive:true,force:true,maxRetries:5})});
  await manager.init();
  const grant=(rights=['policy'])=>extensionHostControls(manager).setHostAccess(id,rights,manager.list().find(r=>r.id===id).fingerprint);
  return {manager,grant};
}

test('host web lookup keeps native cache order until opt-in, reranks only current grants and ignores late work',async t=>{
  const {manager,grant}=await setup(t);
  const run=lookup(manager,async (q,options)=>{
    assert.equal(q,'private');
    assert.deepEqual(options,{...opts,root:'private root',selfNames:['private persona','private name']});
    return cached;
  });
  assert.equal(await run('private',opts),cached);
  const market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-rc.2',fetcher:()=>{throw Error('offline')}});
  const {bytes}=await packOfficial(id);
  const installed=await market.installLocal({zipBase64:bytes.toString('base64'),fileName:id+'.zip'});
  assert.ok(installed.ok,installed.error);
  await manager.reload();
  assert.equal(await run('private',opts),cached);
  assert.ok((await grant()).ok);
  const expected=(...order)=>({...cached,results:order.map(i=>items[i])});
  assert.deepEqual(await run('private',opts),expected(0,2,3,1));
  assert.ok((await manager.updateConfig(id,{preferSummary:true})).ok);
  assert.deepEqual(await run('private',opts),expected(1,3,2,0));
  const requests=[];
  const host=createSlangLookup({
    getSlangEntries:()=>[],getCfg:()=>({slang:{onlineLookup:false}}),getSocialV2State:()=>({}),
    webLookupFn:lookup(manager,async (query,options)=>{requests.push([query,options.mode]);return cached}),
    readThroughSeqV2:()=>0,
  });
  const query='明天南京市的天气预报和穿衣建议';
  const dispatch=lookupType=>host.runAsyncHostLookupForSession('qq:group:123',{lookupType,query});
  for(const mode of ['memory','wiki','history','slang']){
    assert.equal((await dispatch(mode)).source,'local');
  }
  assert.deepEqual(requests,[]);
  const reply=await dispatch('web');
  assert.deepEqual(requests,[[query,'web']]);
  assert.equal(reply.matchedTier,'entity_only');
  assert.equal(reply.hitCount,4);
  assert.match(reply.bodyText,/private B[\s\S]*private D[\s\S]*private C[\s\S]*private A/);
  const started=Promise.withResolvers(),held=Promise.withResolvers();
  const pending=lookup(manager,async()=>{started.resolve();return held.promise})('private',opts);
  await started.promise;
  assert.ok((await grant([])).ok);
  assert.ok((await grant()).ok);
  held.resolve(cached);
  assert.equal(await pending,cached);
  assert.ok((await manager.setEnabled(id,false)).ok);
  assert.equal(await run('private',opts),cached);
  assert.ok((await manager.setEnabled(id,true)).ok);
  assert.deepEqual(await run('private',opts),expected(1,3,2,0));
  assert.ok((await grant([])).ok);
  assert.equal(await run('private',opts),cached);
  await assert.rejects(lookup(manager,async()=>{throw Error('provider unavailable')})('private',opts),/provider unavailable/);
});

test('sandbox receives only anonymous per-request site groups and summary flags, invalid permutations cannot change evidence',async t=>{
  const custom=`export default {
    id:'search-ranking',name:'fixture',version:'1.0.0',hostAccess:['policy'],
    settings:[{key:'bad',type:'text',label:'bad',default:''}],
    actions:{rank:{label:'rank',hidden:true,run:({payload,config})=>{
      if(JSON.stringify(payload)!==JSON.stringify({rows:[
        {site:0,summary:false},{site:0,summary:true},{site:1,summary:false},{site:2,summary:true}
      ]})) throw Error('unexpected payload');
      if(config.bad==='stall')return new Promise(()=>{});
      if(config.bad==='fail')throw Error('offline');
      return {order:config.bad?JSON.parse(config.bad):[3,2,1,0],title:'never accept injected text'};
    }}}
  }`;
  const {manager,grant}=await setup(t,custom);
  assert.ok((await grant()).ok);
  const run=lookup(manager);
  assert.deepEqual(await run('private',opts),{...cached,results:[...items].reverse()});
  for(const bad of ['[1,0,3,3]','[3,1,2,4]','[3,2,1]','[-1,0,1,2]','[3,2,1,"0"]','[3,2,1,0.5]','fail']){
    assert.ok((await manager.updateConfig(id,{bad})).ok);
    assert.equal(await run('private',opts),cached,bad);
  }
  assert.ok((await manager.updateConfig(id,{bad:'stall'})).ok);
  assert.equal(await run('private',opts),cached);
});
