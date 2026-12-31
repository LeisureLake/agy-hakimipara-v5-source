import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const scope='group:1122';
const word='测试冰阔落';
const loads=[];
const hook=registerHooks({resolve(spec,ctx,next){
  if(spec.endsWith('slang-precheck.js'))loads.push(spec);
  return next(spec,ctx);
}});
const {createSlangRuntime}=await import('../.runtime-ts/src/bridge/slang-runtime.js');
test.after(()=>hook.deregister());

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'learner121-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const file=join(root,'words.json'),sessionFile=join(root,'session.json');
  const saved={sessionId:'fixture',preset:'safe',scope};
  const baseline='[{"content":"原词","unknown":42}]';
  await writeFile(sessionFile,JSON.stringify(saved));
  await writeFile(file,baseline);
  let sid=saved.sessionId;
  const cfg={slang:{enabled:true,autoExtract:true,extractMinMessages:1}};
  const entries=[],research=[],prompts=[],waiters=new Map(),cooldowns=new Map();
  const windows=new Map([[scope,[{text:word,sender:'测试者'}]]]);
  const entered=Promise.withResolvers();
  const resume=Promise.withResolvers();
  const api={events:{follow(){}},sessions:{async prompt({sessionId,content}){
    prompts.push(content);
    entered.resolve();
    const output=await resume.promise;
    const row=waiters.get(sessionId)[0];
    clearTimeout(row.timer);
    waiters.delete(sessionId);
    row.resolve(output);
    return {result:{ok:true}};
  }}};
  const runtime=createSlangRuntime({
    STATE_DIR:root,SLANG_SESSION_FILE:sessionFile,SLANG_FILE:file,
    getCfg:()=>cfg,getDshReady:()=>true,getApi:()=>api,getIsAgyBackend:()=>false,
    readJsonSafe:()=>saved,resolvePresetName:()=>'safe',
    getSlangLearnerSessionId:()=>sid,setSlangLearnerSessionId:id=>{sid=id},
    getSlangStoreWritable:()=>true,getSlangEntries:()=>entries,setSlangEntries(){},
    learnerSessions:new Set(),learnerWaiters:waiters,learnerCollectors:new Map(),
    slangWindows:windows,slangExtractionCooldowns:cooldowns,
    canonicalV2Key:k=>k,maybeQueueSlangResearch:items=>research.push(items),log(){},
  });
  const finish=async(output=JSON.stringify([{content:word,source_id:'1'}]))=>{
    resume.resolve(output);
    await runtime.queueSlangTask(()=>{});
    assert.equal(waiters.size,0);
  };
  async function unchanged(){
    assert.deepEqual(entries,[]);
    assert.deepEqual(research,[]);
    assert.equal(await readFile(file,'utf8'),baseline);
  }
  return {runtime,cfg,unchanged,entered:entered.promise,finish,prompts,entries,windows,cooldowns};
}

test('disabled and empty extraction never loads auto research; manual extraction is independent of the auto switch',async t=>{
  const f=await fixture(t);
  f.cfg.slang.autoExtract=false;
  const unsafe='记住黑话 词汇 是指 高风险诈骗内容';
  assert.deepEqual(f.runtime.tryCaptureInlineSlangTeaching(scope,unsafe,{isOwner:true}),{captured:false,blocked:true});
  const {parseInlineSlangTeaching}=await import('../.runtime-ts/src/slang-learner.js');
  assert.deepEqual(parseInlineSlangTeaching(unsafe),{content:'词汇',meaning:'高风险诈骗内容',kind:'term',usage:'',replyHint:''});
  await f.unchanged();
  f.runtime.maybeQueueSlangExtraction(scope);
  await f.runtime.queueSlangTask(()=>{});
  assert.equal(f.prompts.length,0);
  const manual=f.runtime.runSlangExtraction(scope);
  await f.entered;
  await f.finish('[]');
  await manual;
  assert.equal(f.windows.get(scope).length,0);
  assert.deepEqual(loads,[]);
});
test('a revoked queued extraction spends no model call or cooldown',async t=>{
  const f=await fixture(t);
  f.runtime.maybeQueueSlangExtraction(scope);
  f.cfg.slang.autoExtract=false;
  await f.finish();
  assert.equal(f.prompts.length,0);
  assert.equal(f.cooldowns.has(scope),false);
  await f.unchanged();
});
for(const change of ['enabled','autoExtract','replaced','session','cleared']){
  test('late learner output cannot repopulate the store after '+change,async t=>{
    const f=await fixture(t);
    f.runtime.maybeQueueSlangExtraction(scope);
    await f.entered;
    if(change==='session')f.runtime.invalidateSlangLearnerSession();
    else if(change==='cleared')f.windows.clear();
    else if(change==='replaced')f.cfg.slang={...f.cfg.slang,autoExtract:true};
    else f.cfg.slang[change]=false;
    await f.finish();
    await f.unchanged();
    if(change!=='cleared')assert.equal(f.windows.get(scope).length,1);
  });
}
test('current batch alone is admitted and later messages remain pending',async t=>{
  const f=await fixture(t);
  f.runtime.maybeQueueSlangExtraction(scope);
  await f.entered;
  f.windows.get(scope).push({sender:'另一人',text:'新消息'});
  await f.finish();
  assert.equal(f.entries.length,1);
  assert.equal(f.entries[0].scope,scope);
  assert.deepEqual(f.windows.get(scope).map(m=>m.text),['新消息']);
  assert.ok(loads.length);
});
