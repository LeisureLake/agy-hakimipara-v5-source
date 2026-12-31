import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {attachEdgeSpeechProvider,synthesizeSpeech,synthesizeEdgeTts} from '../.runtime-ts/src/tts-engine.js';
import {
  webSearch,clearSearchCache,clearMemeLookupCache,lookupMemeOnline,loadSearchConfig,readDshCredential,
} from '../.runtime-ts/src/web-search.js';

const wav=Buffer.from('524946460400000057415645','hex');
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'providers125-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}));
  return dir;
}
for(const operation of ['detach','replace'])test('registered voice provider aborts pending speech on '+operation,async t=>{
  const cacheDir=await temp(t);
  const started=Promise.withResolvers(),pending=Promise.withResolvers();
  const detach=attachEdgeSpeechProvider(async ({signal})=>{started.resolve(signal);return pending.promise});
  t.after(detach);
  const options={cacheDir,text:'仅用于测试',config:{engine:'edge',fallbackToSystem:true}};
  const rendered=synthesizeSpeech(options);
  const signal=await started.promise;
  if(operation==='replace')t.after(attachEdgeSpeechProvider(async()=>wav));
  detach();
  pending.resolve(wav);
  await assert.rejects(rendered,{name:'AbortError'});
  assert.ok(signal.aborted);
  assert.deepEqual(await readdir(cacheDir),[]);
  if(operation==='replace')assert.equal((await synthesizeEdgeTts('新语音')).ext,'.wav');
});

test('provider registration identity separates caches even when reusing a function',async t=>{
  const cacheDir=await temp(t);
  let calls=0;
  const provider=async()=>{calls++;return wav};
  const options={cacheDir,text:'同一个音色',config:{engine:'edge',fallbackToSystem:false}};
  t.after(attachEdgeSpeechProvider(provider));
  await synthesizeSpeech(options);
  await synthesizeSpeech(options);
  assert.equal(calls,1);
  t.after(attachEdgeSpeechProvider(provider));
  await synthesizeSpeech(options);
  assert.equal(calls,2);
});

const settings=host=>({provider:'searxng',searxng:{baseUrl:'https://'+host+'.invalid'},maxResults:5});
const answer=label=>new Response(JSON.stringify({results:[1,2,3].map(i=>({title:label+i,url:'https://source.invalid/'+i}))}));
async function searchScope(t){
  const root=await temp(t);
  clearSearchCache();clearMemeLookupCache();
  t.after(()=>{clearSearchCache();clearMemeLookupCache()});
  const old=process.env.DSH_HOME;
  process.env.DSH_HOME=root;
  t.after(()=>{if(old===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=old});
  await writeFile(join(root,'.credentials.yaml'),'refs:\n  PROVIDER_TEST_125: "synthetic"\n');
  assert.equal(readDshCredential('PROVIDER_TEST_125'),'synthetic');
  const save=(dir,host)=>writeFile(join(dir,'config.json'),JSON.stringify({webSearch:settings(host)}));
  await save(root,'one');
  assert.equal(loadSearchConfig(root).provider,'searxng');
  return {root,save};
}

test('search cache respects provider, workspace, time range, page and per-call result budget',async t=>{
  const {root,save}=await searchScope(t);
  const other=join(root,'next');
  await mkdir(other);
  await save(other,'one');
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{calls.push(new URL(url));return answer('call'+calls.length+'-')});
  const run=(options={})=>webSearch('public news',{root,maxResults:1,...options});
  const first=await run();
  assert.equal(first.results.length,1);
  assert.equal((await run()).results[0].title,'call1-1');
  assert.equal((await run({maxResults:2})).results.length,2);
  assert.equal((await run({pageno:2})).results[0].title,'call3-1');
  assert.equal((await run({timeRange:'year'})).results[0].title,'call4-1');
  assert.equal((await run({root:other})).results[0].title,'call5-1');
  await save(root,'two');
  assert.equal((await run()).results[0].title,'call6-1');
  assert.equal(calls.at(-1).hostname,'two.invalid');
  assert.equal(calls[2].searchParams.get('pageno'),'2');
  assert.equal(calls[3].searchParams.get('time_range'),'year');
});

test('host lookup does not reuse an earlier provider after a configuration change',async t=>{
  const {root,save}=await searchScope(t);
  const query='南京市明天天气预报';
  t.mock.method(globalThis,'fetch',async url=>answer(new URL(url).hostname));
  const run=()=>lookupMemeOnline(query,{root,mode:'web',maxResults:1,fetchImpl:async()=>({statusCode:404,body:''})});
  assert.equal((await run()).results[0].title,'one.invalid1');
  await save(root,'two');
  assert.equal((await run()).results[0].title,'two.invalid1');
});

test('clearing web search prevents a pending request from repopulating the active cache',async t=>{
  const {root}=await searchScope(t);
  const started=Promise.withResolvers(),held=Promise.withResolvers();
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    if(++calls===1){started.resolve();return held.promise}
    return answer('new');
  });
  const run=()=>webSearch('news',{root});
  const pending=run();
  await started.promise;
  clearSearchCache();
  held.resolve(answer('old'));
  assert.equal((await pending).results[0].title,'old1');
  assert.equal((await run()).results[0].title,'new1');
});

test('completed host search releases its deadline timer immediately',async t=>{
  const original=setTimeout,clear=clearTimeout,handles=new Set();
  t.mock.method(globalThis,'clearTimeout',timer=>{handles.delete(timer);clear(timer)});
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
    const timer=original(fn,ms,...args);
    if(ms===1250)handles.add(timer);
    return timer;
  });
  await lookupMemeOnline('public news',{mode:'web',timeoutMs:1250,searchFn:async()=>[{title:'news'}]});
  assert.equal(handles.size,0);
});
