import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {packOfficial} from './pack-official118.mjs';

test('bundled policy ZIPs install offline, never replace the old index or silently grant permission',async t=>{
  const stateDir=await mkdtemp(join(tmpdir(),'bundled120-')),extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  const manager=createExtensionManager({stateDir,extensionsDir,sandbox:true});
  t.after(async()=>{await manager.close();await rm(stateDir,{recursive:true,force:true,maxRetries:3})});
  await manager.init();
  const localCatalogDir=resolve('.runtime-ts/market-catalog');
  const market=createExtensionMarket({extensionManager:manager,localCatalogDir,pluginVersion:'5.0.0-rc.2',
    getConfig:()=>({extensions:{market:{sourceMode:'local'}}}),fetcher:async()=>{throw Error('offline')}});
  const old=JSON.parse(await readFile('resources/market-catalog/index.json','utf8'));
  const catalog=JSON.parse(await readFile(join(localCatalogDir,'index.json'),'utf8'));
  assert.deepEqual(catalog.modules.slice(0,old.modules.length),old.modules);
  assert.equal(new Set(catalog.modules.map(m=>m.id)).size,catalog.modules.length);
  for(const id of ['repeat-chain','idiom-analyzer','video-extractor']){
    const row=catalog.modules.find(m=>m.id===id);
    assert.ok(row,id);
    assert.equal(row.capsuleId,id);
    assert.equal(row.capsuleLabel,row.name);
    assert.equal(row.minPluginVersion,'5.0.0-rc.2');
    const pack=await packOfficial(id);
    assert.equal(row.sha256,pack.sha256);
    assert.deepEqual(await readFile(join(localCatalogDir,row.path)),pack.bytes);
    const installed=await market.install(id);
    assert.equal(installed.ok,true,installed.error);
    await manager.reload();
    const item=manager.list().find(p=>p.id===id);
    assert.deepEqual(item.hostAccess,['policy']);
    assert.deepEqual(item.granted,[]);
  }
});
