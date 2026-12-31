import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {handleExtensionMarket} from '../.runtime-ts/src/v5/extension-market-routes.js';

test('bundled selection ignores remote registries, preserves installed code and never grants access',async t=>{
  const stateDir=await mkdtemp(join(tmpdir(),'preset123-')),extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  const manager=createExtensionManager({stateDir,extensionsDir,sandbox:true});
  t.after(async()=>{await manager.close();await rm(stateDir,{recursive:true,force:true,maxRetries:4})});
  await manager.init();
  let network=0;
  const market=createExtensionMarket({extensionManager:manager,localCatalogDir:resolve('.runtime-ts/market-catalog'),
    pluginVersion:'5.0.0-rc.2',getConfig:()=>({extensions:{market:{sourceMode:'github'}}}),
    fetcher:async()=>{network++;throw Error('unexpected remote')}});
  const mode=market.getMarketConfig().sourceMode;
  assert.notEqual(mode,'local');
  async function add(id){
    let result;
    await handleExtensionMarket({extensionManager:manager,extensionMarket:market,req:{method:'POST'},
      url:new URL('http://localhost/api/extensions/market/install'),readBody:async()=>({id,bundled:true}),
      maybeSyncQqFileBridgeMcp(){},sendJson:r=>{result=r}});
    return result;
  }
  const id='repeat-chain';
  const both=await Promise.all([add(id),add(id)]);
  assert.equal(both.filter(r=>r.ok).length,1);
  assert.equal(both.find(r=>!r.ok)?.status,409);
  assert.equal((await add(id)).preserved,true);
  assert.deepEqual(manager.list().find(p=>p.id===id).granted,[]);
  await writeFile(join(stateDir,'index.json'),JSON.stringify({schema:1,modules:[]}));
  const empty=createExtensionMarket({extensionManager:manager,localCatalogDir:stateDir,
    pluginVersion:'5.0.0-rc.2',getConfig:()=>({extensions:{market:{sourceMode:'local'}}})});
  const listing=await empty.list();
  assert.equal(listing.list.find(item=>item.id===id)?.delisted,true);
  const own=join(extensionsDir,'idiom-analyzer.mjs');
  await writeFile(own,'// keep');
  assert.equal((await add('idiom-analyzer')).ok,false);
  assert.equal(await readFile(own,'utf8'),'// keep');
  assert.equal((await add('unknown-package')).ok,false);
  assert.equal(network,0);
  assert.equal(market.getMarketConfig().sourceMode,mode);
});
