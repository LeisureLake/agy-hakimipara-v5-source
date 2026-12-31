import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createSqliteMemoryEngine} from '../.runtime-ts/src/memory-sqlite.js';
import {createDialogueTasks} from '../.runtime-ts/src/v5/semantic-memory.js';

async function scratch(t){
  const dir=await mkdtemp(join(tmpdir(),'issues126-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
  return dir;
}
test('#388 allow only a direct cache child with an approved hash and extension', async t=>{
  const root=await scratch(t);
  const folder=join(root,'state','media-cache');
  await mkdir(join(folder,'sub'),{recursive:true});
  const hook=resolve('.runtime-ts/cat-workspace/.agents/plugins/qq-cat-runtime/guard-hook.mjs');
  for(const [file,expected] of [['img_abcdef012345.mp4','allow'],['img_0.mp4','deny'],
    ['img_abcdef012345.mp4.exe','deny'],['sub/img_abcdef012345.mp4','deny'],['../img_abcdef012345.mp4','deny']]){
    const Path=join(folder,file);
    await writeFile(Path,'fixture');
    const input=JSON.stringify({toolCall:{name:'read_file',args:{Path}}});
    const result=execFileSync(process.execPath,[hook],{input,encoding:'utf8',env:{...process.env,QQ_CAT_DATA_DIR:root}});
    assert.equal(JSON.parse(result).decision,expected,file);
  }
});

test('#390 sleep timeout is isolated from live classification',async()=>{
  for(const [configured,requested,expected] of [[6000,0,45000],[60000,0,60000],[6000,52000,52000]]){
    let seen;
    const tasks=createDialogueTasks({chatJson:async opts=>{seen=opts;return {facts:[]}}},()=>({timeoutMs:configured}));
    await tasks.consolidateEventsWithLlm({events:[{text:'test'}],timeoutMs:requested});
    assert.equal(seen.timeoutMs,expected);
  }
});
async function memory(t){
  const stateDir=await mkdtemp(join(tmpdir(),'memory126-'));
  const mem=createSqliteMemoryEngine({stateDir,log(){}});
  t.after(async()=>{mem.close();await rm(stateDir,{recursive:true,force:true,maxRetries:4});});
  return mem;
}
function populate(mem,counts){
  for(const [n,count] of counts.entries()){
    const groupId=String(90001+n);
    for(let i=0;i<count;i++)mem.recordEvent({groupId,userId:'70001',scope:'qq:group:'+groupId,nickname:'A',text:'摄影 '+i,ts:Date.now()+i});
  }
}
test('#390 distribute the shared budget and honor the explicit total even on errors',async t=>{
  const mem=await memory(t);
  populate(mem,[175,175,175,175]);
  const seen={};
  await mem.runSleepConsolidationAsync({batchSize:20,maxBatchesPerScope:'',llmConsolidate:async({scope})=>{
    seen[scope]=(seen[scope]??0)+1;return {facts:[]};
  }});
  assert.deepEqual(Object.values(seen),[4,4,4,4]);
  let calls=0;
  const result=await mem.runSleepConsolidationAsync({maxTotalBatches:1,llmConsolidate:async()=>{calls++;throw Error('offline')}});
  assert.equal(calls,1);
  assert.equal(result.dlqEnqueued,1);
  assert.equal(result.watermarkBatchesAdvanced,0);
});
test('#390 reserve a slot for an unprocessed small group and carry unused budget forward',async t=>{
  const mem=await memory(t);
  populate(mem,[200,190]);
  const pass=(options)=>mem.runSleepConsolidationAsync({batchSize:15,...options});
  await pass({maxBatchesPerScope:1,llmConsolidate:async()=>({facts:[]})});
  for(let i=0;i<5;i++)mem.recordEvent({groupId:'90003',userId:'70001',scope:'qq:group:90003',text:'小群 '+i,ts:Date.now()+i});
  const seen=[];
  await pass({maxScopes:2,maxTotalBatches:6,llmConsolidate:async({scope})=>{seen.push(scope);return {facts:[]}}});
  assert.deepEqual(seen,['qq:group:90003',...Array(5).fill('qq:group:90001')]);
});

test('#390 slow task heartbeat is cleared even after an error',async t=>{
  const {withTaskHeartbeat}=await import('../.runtime-ts/src/bridge/v5-companion-jobs.js');
  t.mock.timers.enable({apis:['setInterval']});
  const beats=[];
  const task={id:43};
  await assert.rejects(withTaskHeartbeat({heartbeatTask:job=>beats.push(job)},task,async()=>{
    t.mock.timers.tick(30000);
    throw Error('provider failed');
  }),/provider failed/);
  t.mock.timers.tick(60000);
  assert.deepEqual(beats,[task]);
});

import {DatabaseSync} from 'node:sqlite';
test('#389 balanced graph keeps fresh global knowledge, separates platforms and excludes private rows',async t=>{
  const stateDir=await mkdtemp(join(tmpdir(),'map126-'));
  const mem=createSqliteMemoryEngine({stateDir,log(){}});
  t.after(async()=>{mem.close();await rm(stateDir,{recursive:true,force:true,maxRetries:4});});
  const db=new DatabaseSync(join(stateDir,'memory-v2.sqlite'));
  try{
    const stmt=db.prepare('INSERT INTO memory_facts(scope,category,content,importance,created_at,updated_at,visibility) VALUES(?,?,?,?,?,?,?)');
    const add=(scope,category,text,score,visibility='public')=>stmt.run(scope,category,text,score,Date.now(),Date.now(),visibility);
    for(let i=0;i<95;i++){
      add('group:42','群友画像','member'+i,5);
      add(i%2?'group:42':'qq:group:42','技术','qq'+i,3);
      add('wechat:group:42','技术','wx'+i,2);
      add('global','知识卡片','hot'+i,4);
    }
    add('global','知识卡片','fresh',1);
    add('private:123','其他','secret',5);
    add('desktop:pet','其他','secret',5);
    add('global','其他','secret',5,'dm');
  } finally {db.close();}
  const facts=(opts={})=>mem.getStarMapGraph(opts).nodes.filter(x=>x.type==='fact');
  const all=facts();
  assert.equal(all.length,65);
  assert.ok(all.some(x=>x.content==='fresh'));
  assert.ok(all.every(x=>x.content!=='secret'));
  assert.ok(all.filter(x=>x.category==='群友画像').length<=16);
  const count=p=>all.filter(x=>x.content.startsWith(p)).length;
  assert.ok(count('wx')>0 && Math.abs(count('wx')-count('qq'))<=1);
  const small=facts({limitNodes:30});
  assert.ok(small.length>0 && small.filter(x=>x.scope==='global').length<=Math.ceil(small.length/4));
  const local=facts({groupId:'42'});
  assert.ok(local.length && local.every(x=>['group:42','qq:group:42'].includes(x.scope)));
  assert.ok(local.filter(x=>x.category==='群友画像').length<=Math.ceil(local.length*.35));
});
import {sleepFactWriter} from '../.runtime-ts/src/v5/sleep-knowledge.js';
import {normalizeSemanticAuxConfig} from '../.runtime-ts/src/semantic-backend.js';
const publicFact={content:'音频分轨处理需要分别绑定独立轨道',category:'知识卡片',factKey:'知识.音频分轨',globalScope:true};
const sampleEvents=[{userId:'67890',nickname:'【管理员】晨风',text:'分别给音频源绑定轨道就能分轨录制'}];
test('#391 private, unknown, disabled, stale and malformed promotions stay local',async()=>{
  assert.equal(normalizeSemanticAuxConfig({}).autoPromoteGlobalKnowledge,false);
  assert.equal(normalizeSemanticAuxConfig({autoPromoteGlobalKnowledge:'true'}).autoPromoteGlobalKnowledge,false);
  let enabled=false, prompt, row=publicFact;
  const {consolidateEventsWithLlm:run}=createDialogueTasks({chatJson:async opts=>{
    prompt=opts.systemPrompt;return {facts:[row]};
  }},()=>({autoPromoteGlobalKnowledge:enabled}));
  const parse=async scope=>(await run({scope,roleName:'小星',events:sampleEvents})).facts[0];
  const write=(scope,fact)=>sleepFactWriter(scope,sampleEvents,1)(fact,'原话');
  const group='qq:group:42';
  assert.equal(write(group,await parse(group)).scope,group);
  assert.doesNotMatch(prompt,/globalScope/);
  enabled=true;
  for(const scope of ['private:42','wechat:private:42','qq:private:42','desktop:pet','ext:group:42','group:','']){
    assert.equal(write(scope,await parse(scope)).scope,scope);
    assert.doesNotMatch(prompt,/globalScope/);
  }
  const good=await parse(group);
  assert.match(prompt,/globalScope/);
  assert.equal(write(group,structuredClone(good)).scope,group);
  assert.equal(write('group:43',good).scope,'group:43');
  const writer=sleepFactWriter(group,sampleEvents,1);
  const accepted=writer(good,'原文');
  assert.equal(accepted.scope,'global');
  assert.equal(accepted.quote,'');
  assert.equal(accepted.ownerUid,'');
  assert.deepEqual(accepted.hooks,[]);
  assert.equal(writer(await parse(group),'原文').scope,'global');
  assert.equal(writer(await parse(group),'原文').scope,group);
  for(const patch of [{ownerUid:'x'},{hooks:['晨风']},{factKey:'知识.晨风'},{globalScope:'true'},
      ...['本群','晨风','小星','IP 127.0.0.1','@A','QQ123456','www.test.invalid','群友'].map(x=>({content:x+publicFact.content}))]){
    row={...publicFact,...patch};
    assert.equal(write(group,await parse(group)).scope,group,JSON.stringify(patch));
  }
  enabled=false;
  assert.equal(write(group,good).scope,group);
});

test('#391 SQLite sleep and DLQ replay use the same unquoted knowledge path',async t=>{
  const mem=await memory(t);
  let row=publicFact;
  const {consolidateEventsWithLlm}=createDialogueTasks({chatJson:async()=>({facts:[row]})},
    ()=>({autoPromoteGlobalKnowledge:true}));
  const add=()=>{for(let i=0;i<6;i++)mem.recordEvent({...sampleEvents[0],text:sampleEvents[0].text+i,
    scope:'qq:group:42',groupId:'42',ts:Date.now()+i});};
  add();
  const pass=await mem.runSleepConsolidationAsync({llmConsolidate:consolidateEventsWithLlm});
  assert.equal(pass.llmFactsAdded,1);
  const cards=()=>mem.getStarMapGraph({}).nodes.filter(n=>n.type==='fact'&&n.scope==='global'&&n.factKey===publicFact.factKey);
  assert.equal(cards().length,1);
  add();
  row={...publicFact,content:'音频分轨导出时应设置每条轨道的独立编码参数'};
  const fail=await mem.runSleepConsolidationAsync({llmConsolidate:async()=>{throw Error('offline')}});
  assert.equal(fail.dlqEnqueued,1);
  const replay=await mem.replayDlqItem(mem.listDlq({})[0].id,{llmConsolidate:consolidateEventsWithLlm});
  assert.ok(replay.ok,JSON.stringify(replay));
  assert.deepEqual(cards().map(n=>n.content),[row.content]);
  assert.ok(mem.archiveFact(cards()[0].factId));
  assert.equal(cards().length,0);
});
test('#391 opt in survives partial settings edits and can be fully revoked',()=>{
  const enabled=normalizeSemanticAuxConfig({autoPromoteGlobalKnowledge:true});
  const saved=JSON.parse(JSON.stringify(enabled));
  assert.equal(saved.autoPromoteGlobalKnowledge,true);
  const next=normalizeSemanticAuxConfig({sleepLlmEnabled:true},enabled);
  assert.equal(next.autoPromoteGlobalKnowledge,true);
  const revoked=normalizeSemanticAuxConfig({autoPromoteGlobalKnowledge:false},next);
  assert.equal(normalizeSemanticAuxConfig(JSON.parse(JSON.stringify(revoked))).autoPromoteGlobalKnowledge,false);
});