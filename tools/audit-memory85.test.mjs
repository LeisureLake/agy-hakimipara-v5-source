import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {createSharedMemoryStore, normalizeSharedMemoryConfig} from '../.runtime-ts/src/shared-memory.js';
import {createSharedMemoryAndGenericRoutes} from '../.runtime-ts/src/routes/shared-memory.js';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger85-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const filePath = path.join(dir, 'ledger.json');
  const open = () => createSharedMemoryStore({filePath});
  const store = open();
  const post = async (body, ledger = store, action = 'upsert') => {
    let result;
    const route = createSharedMemoryAndGenericRoutes({
      getCfg:()=>({}), sharedMemory: ledger, normalizeSharedMemoryConfig, log() {},
    });
    const url = new URL('http://localhost/api/shared-memory/admin/' + action);
    await route({method:'POST',headers:{}},{},url,{
      readBody: async()=>body, sendJson: (data,status=200)=>{result={status,data};},
    });
    return result;
  };
  return {dir,filePath,store,open,post};
}
const visible = store => store.query({canReadOwner:true}).items.map(x=>x.content).sort();

test('independent ledger writers preserve updates and promptly invalidate public prompt caches', t=>{
  const {store,open} = fixture(t);
  const other = open();
  assert.deepEqual(visible(other), []);
  const first = store.upsert({content:'public edit',visibility:'public',canWriteOwner:true}).entry;
  other.upsert({content:'private edit',canWriteOwner:true});
  assert.deepEqual(visible(open()),['private edit','public edit']);
  assert.match(store.buildPromptInjection({isGroupSession:true}),/public edit/);
  other.updateById(first.id,{visibility:'owner'},{canWriteOwner:true});
  assert.equal(store.buildPromptInjection({isGroupSession:true}),'');
});

test('removing one duplicated v4 id never removes a hidden owner entry', t=>{
  const {store,filePath,open} = fixture(t);
  const id = 'sm_shared1';
  fs.writeFileSync(filePath, JSON.stringify([{id,visibility:'public',content:'public'}, {id,visibility:'owner',content:'secret'}]));
  assert.ok(store.removeById(id).ok);
  assert.deepEqual(visible(open()), ['secret']);
  assert.equal(store.query().totalVisible,0);
});

test('a malformed ledger cannot be silently replaced, and repair is retried', async t=>{
  const {store,filePath,post} = fixture(t);
  for (const raw of ['{broken', '{"entries":"bad"}']) {
    fs.writeFileSync(filePath, raw);
    assert.throws(()=>store.upsert({content:'attempt',canWriteOwner:true}));
    assert.equal(fs.readFileSync(filePath,'utf8'),raw);
    assert.notEqual((await post({content:'attempt'})).status,200);
    assert.equal(fs.readFileSync(filePath,'utf8'),raw);
  }
  fs.writeFileSync(filePath,'[]');
  assert.ok(store.upsert({content:'repaired',canWriteOwner:true}).ok);
});

test('exclusive creation collision does not remove a competing temp file', t=>{
  const {filePath,store} = fixture(t);
  const original = crypto.randomBytes;
  t.mock.method(crypto,'randomBytes',n=>n===3?Buffer.alloc(3,7):original(n));
  const temporary = filePath + '.' + process.pid + '.070707.tmp';
  fs.writeFileSync(temporary, 'keep');
  assert.throws(()=>store.upsert({content:'attempt',canWriteOwner:true}), {code:'EEXIST'});
  assert.equal(fs.readFileSync(temporary, 'utf8'),'keep');
});

test('parallel route mutations stage asynchronously, preserve opaque fields, and keep warm prompt reads in memory', async t=>{
  const {filePath,store,open,post} = fixture(t);
  fs.writeFileSync(filePath, JSON.stringify({version:1,qzoneIndexVersion:1,custom:'keep',entries:[]}));
  const other = open();
  const sync = [];
  for (const key of ['mkdirSync','readFileSync','writeFileSync','existsSync']) {
    const real=fs[key];
    t.mock.method(fs,key,(...args)=>{sync.push(key);return real(...args);});
  }
  const results=await Promise.all(Array.from({length:8},(_,i)=>post({content:'v'+i,visibility:'public'},i%2?store:other)));
  assert.ok(results.every(r=>r.status===200));
  assert.equal(sync.length,0,JSON.stringify(sync));
  const stat = t.mock.method(fs,'statSync');
  for (let i=0;i<20;i++) assert.match(store.buildPromptInjection({isGroupSession:true}),/v7/);
  assert.equal(stat.mock.callCount(),0);
  t.mock.restoreAll();
  assert.equal(JSON.parse(fs.readFileSync(filePath,'utf8')).custom,'keep');
  assert.equal(visible(open()).length,8);
});

test('external revision during staging wins and a retry re-reads that revision', async t=>{
  const {filePath,store,open,post,dir}=fixture(t);
  store.upsert({content:'first',canWriteOwner:true});
  const original=fs.promises.writeFile;
  t.mock.method(fs.promises,'writeFile',async (...args)=>{
    await original(...args);
    fs.writeFileSync(filePath, JSON.stringify([{id:'sm_123456',content:'external'}]));
  });
  const failed=await post({content:'pending'});
  assert.notEqual(failed.status,200);
  t.mock.restoreAll();
  assert.equal((await post({content:'retry'})).status,200);
  assert.deepEqual(visible(open()),['external','retry']);
  assert.deepEqual(fs.readdirSync(dir),['ledger.json']);
});

test('failed staging is cleaned up without charging group quota or poisoning the queue', async t=>{
  const {store,dir,open}=fixture(t);
  const write = content => store.routeWrites.upsert({content,source:'group:42',visibility:'public'});
  const original = fs.promises.writeFile;
  t.mock.method(fs.promises,'writeFile',async (...args)=>{
    await original(...args);
    throw new Error('injected disk failure');
  });
  await assert.rejects(write('failed'),/injected disk failure/);
  assert.deepEqual(fs.readdirSync(dir),[]);
  t.mock.restoreAll();
  const results=await Promise.allSettled(['one','two','three'].map(write));
  assert.deepEqual(results.map(r=>r.status),['fulfilled','fulfilled','rejected']);
  assert.deepEqual(visible(open()),['one','two']);
});

test('async mutations preserve the legacy qzone index and reset it after deletion',async t=>{
  const {store,filePath,open}=fixture(t);
  const options={canWriteOwner:true};
  const created=await store.routeWrites.upsert({...options,category:'qzone',content:'post'});
  const ledger=JSON.parse(fs.readFileSync(filePath,'utf8'));
  ledger.entries[0].category='note';
  fs.writeFileSync(filePath,JSON.stringify(ledger.entries));
  await store.routeWrites.upsert({...options,content:'note'});
  assert.equal(open().query({canReadOwner:true}).items.find(x=>x.id===created.entry.id).category,'qzone');
  await store.routeWrites.removeById(created.entry.id,options);
  assert.deepEqual(JSON.parse(fs.readFileSync(filePath+'.qzone-index.json','utf8')).fingerprints,[]);
  assert.deepEqual(visible(open()),['note']);
});

test('async edits re-tokenize only changed text and never reuse visibility decisions', async t=>{
  const {store}=fixture(t);
  const api=store.routeWrites;
  const owner={canWriteOwner:true};
  await api.upsert({...owner,content:'\u5c71\u9876 sunrise'});
  const shared=await api.upsert({...owner,visibility:'public',content:'\u6d77\u8fb9 sunrise'});
  const segment=Intl.Segmenter && t.mock.method(Intl.Segmenter.prototype,'segment');
  const prompt=(word,privateChat=false)=>store.buildPromptInjection({
    contextQuery:word,isGroupSession:!privateChat,isOwnerSession:privateChat,
  });
  assert.match(prompt('sunrise',true),/sunrise/);
  if(segment) assert.equal(segment.mock.callCount(),2);
  await api.updateById(shared.entry.id,{content:'\u6d77\u8fb9 sunset'},owner);
  assert.match(prompt('sunset',true),/sunset/);
  if(segment) assert.equal(segment.mock.callCount(),3);
  await api.updateById(shared.entry.id,{visibility:'owner'},owner);
  assert.equal(prompt('sunset'),'');
  assert.match(prompt('sunset',true),/sunset/);
  if(segment) assert.equal(segment.mock.callCount(),3);
});
