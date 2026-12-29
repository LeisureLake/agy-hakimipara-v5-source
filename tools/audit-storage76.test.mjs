import { createVectorSync } from '../.runtime-ts/src/v5/vector-index.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { createLocalInstaller, createPackageDownloader } from '../.runtime-ts/src/v5/market-packages.js';
import { createExtensionManager } from '../.runtime-ts/src/extensions-loader.js';
import { handleUiPrefs } from '../.runtime-ts/src/v5/admin-appearance.js';
import { DEFAULT_UI_OPTICS } from '../.runtime-ts/src/v5/ui-preferences.js';

function sandbox(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'market76-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true, maxRetries:4}));
  return dir;
}
function fixture(t) {
  const dir = sandbox(t);
  const dirOf = id => join(dir,id);
  const list = () => [{id:'sample'}];
  const manager = { list, reload:async ({validate})=>validate(list()) };
  const installer = createLocalInstaller({extensionManager:manager,extDir:()=>dir,dirOf,log:()=>{}});
  const change = () => installer.placeLocalPackageAtomic({
    id:'sample', manifest:{name:'Test'}, files:new Map([['index.mjs',Buffer.from('new')],['assets/a',Buffer.from('asset')]]),
  });
  fs.mkdirSync(dirOf('sample'));
  fs.writeFileSync(dirOf('sample/index.mjs'),'old');
  fs.writeFileSync(dirOf('sample.js'),'legacy');
  return {dirOf,dir,change,manager};
}

test('failure moving a second legacy target restores the first, including file contents',async t=>{
  const {dirOf,dir,change} = fixture(t);
  const rename = fs.promises.rename.bind(fs.promises);
  t.mock.method(fs.promises,'rename',async (from,to)=>{
    if (basename(from)==='sample.js') throw Object.assign(Error('second backup'),{code:'EIO'});
    return rename(from,to);
  });
  await assert.rejects(change(), /second backup/);
  assert.equal(fs.readFileSync(dirOf('sample/index.mjs'),'utf8'),'old');
  assert.equal(fs.readFileSync(dirOf('sample.js'),'utf8'),'legacy');
  assert.deepEqual(fs.readdirSync(dir).sort(),['sample','sample.js']);
});

test('locked extension retries yield to the event loop before publication',async t=>{
  const {dirOf,change} = fixture(t);
  const rename = fs.promises.rename.bind(fs.promises);
  let beat = false, calls = 0;
  t.mock.method(fs.promises,'rename',async (from,to)=>{
    if (++calls===1) {
      setImmediate(()=>{beat=true;});
      throw Object.assign(Error('locked'),{code:'EBUSY'});
    }
    assert.equal(beat,true);
    return rename(from,to);
  });
  await change();
  assert.equal(fs.readFileSync(dirOf('sample/index.mjs'),'utf8'),'new');
  assert.equal(fs.readFileSync(dirOf('sample/assets/a'),'utf8'),'asset');
  assert.equal(calls,4);
});

test('extension validation failure recovers directory and legacy file before reloading',async t=>{
  const {dirOf,change,manager} = fixture(t);
  let calls=0;
  manager.reload = async () => {
    if (++calls === 1) throw Error('invalid manifest');
    assert.equal(fs.readFileSync(dirOf('sample/index.mjs'),'utf8'),'old');
    assert.equal(fs.readFileSync(dirOf('sample.js'),'utf8'),'legacy');
  };
  await assert.rejects(change(),/invalid manifest/);
  assert.equal(calls,2);
});

test('local package read verifies bytes and refuses missing and changed packages',async t=>{
  const dir=sandbox(t);
  const read=createPackageDownloader({resolvedLocalCatalogDir:dir});
  const info={path:'sample.zip',id:'sample',name:'sample',sha256:createHash('sha256').update('original').digest('hex')};
  const download=()=>read({origin:'local'},info);
  await assert.rejects(download(),/找不到/);
  fs.writeFileSync(join(dir,info.path),'original');
  assert.equal((await download()).toString(),'original');
  fs.writeFileSync(join(dir,info.path),'changed');
  await assert.rejects(download(),/SHA-256/);
});

test('concurrent scaffold creation publishes one complete directory and no pending tree',async t=>{
  const dir=sandbox(t);
  const extensionsDir=join(dir,'extensions');
  const manager=createExtensionManager({stateDir:dir,extensionsDir,sandbox:false});
  try {
    await manager.init();
    const results=await Promise.all(['Alpha','Beta'].map(name=>manager.createScaffold({id:'sample',name})));
    assert.equal(results.filter(r=>r.ok).length,1);
    assert.equal(results.filter(r=>r.status===409).length,1);
    assert.deepEqual(fs.readdirSync(join(extensionsDir,'sample')).sort(),['.hakimi-cache','LICENSE','README.md','extension.json','index.mjs']);
    assert.equal(fs.readdirSync(extensionsDir).some(f=>f.startsWith('.scaffold-')),false);
  } finally {await manager.close();}
});

test('flat preferences, nested optics, and partial updates with null prefs preserve other sections',async t=>{
  const root=sandbox(t);
  async function post(body) {
    let response;
    await handleUiPrefs({STATE_DIR:root,ROOT:root,DEFAULT_UI_OPTICS,req:{method:'POST',headers:{}},
      url:new URL('http://localhost/api/ui-prefs'),readBody:async()=>body,
      readJsonSafe:file=>JSON.parse(fs.readFileSync(file,'utf8')),
      atomicWriteJson:(file,value)=>fs.writeFileSync(file,JSON.stringify(value)),
      sendJson:data=>{response=data;}});
    return response;
  }
  assert.equal((await post({theme:'dark'})).prefs.theme,'dark');
  assert.equal((await post({prefs:{optics:{frost:12}}})).optics.frost,12);
  const out=await post({prefs:null,sidebar:{}});
  assert.equal(out.prefs.theme,'dark');
  assert.equal(out.optics.frost,12);
});

function vectorFixture(t) {
  const dir = sandbox(t);
  const file = join(dir, 'index.json');
  const stats = { calls: 0, refresh: 0 };
  const model = 'local-hash-256d';
  const original = JSON.stringify({model, items:{old:[1]}, hashes:{old:'keep'}});
  fs.writeFileSync(file, original);
  const sync = createVectorSync(file, {
    model: () => model, reload: () => true, refresh() { stats.refresh++; },
  }, {
    getCfg: () => ({semanticAux:{embeddingEnabled:true,embeddingBackend:'local-hash'}}),
    semanticAux:{async embedText(){ stats.calls++; return [0.12345678]; }},
  }, {defaultLimit:5,eligible:()=>true,textOf:e=>e.id,diagnostic:()=> 'test:vector'});
  return { dir, file, original, stats, update: () => sync([{id:'new'}]) };
}

for (const operation of ['readFile','rename']) {
  test('vector index preserves prior bytes and permits retry after failed '+operation, async t => {
    const { dir, file, original, stats, update } = vectorFixture(t);
    const actual = fs.promises[operation];
    const mock = t.mock.method(fs.promises, operation, async (...args) => {
      if (args[operation==='rename'?1:0] === file) throw Object.assign(new Error('busy'), {code:'EBUSY'});
      return actual(...args);
    });
    await assert.rejects(update(), {code:'EBUSY'});
    mock.mock.restore();
    assert.deepEqual(fs.readdirSync(dir),['index.json']);
    assert.equal(fs.readFileSync(file,'utf8'),original);
    assert.equal(stats.refresh,0);
    const before = stats.calls;
    const results = await Promise.all(Array.from({length:16},update));
    assert.ok(results.every(r=>r.embedded===1));
    assert.equal(stats.calls,before+1);
    assert.equal(stats.refresh,1);
    const disk = JSON.parse(fs.readFileSync(file,'utf8'));
    assert.deepEqual(disk.items,{old:[1],new:[0.123457]});
    assert.equal(disk.hashes.old,'keep');
    assert.equal((await update()).skipped,1);
  });
}
