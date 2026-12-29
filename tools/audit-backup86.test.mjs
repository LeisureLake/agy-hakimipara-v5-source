import {execFileSync,spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { runArchive } from '../.runtime-ts/src/v5/backup-archive.js';

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'hakimi-archive-'));
  const root = path.join(dir,'data');
  await fs.mkdir(path.join(root,'state'),{recursive:true});
  await fs.mkdir(path.join(root,'roles'));
  const write = (key, value) => fs.writeFile(path.join(root,key),typeof value==='string'?value:JSON.stringify(value));
  await write('config.json',{role:'系统',ownerQQ:'888',provider:{apiKey:'not-for-export',maxTokens:1024}});
  await write('slang.json', [{term:'健忘',scope:'qq:group:1'}]);
  await write('roles/系统.md','系统角色\n');
  await write('state/extensions-config.json',{configs:{demo:{enabled:true,groups:['1'],token:'private',credentials:['private']}}});
  await write('state/extensions-state.json',{disabled:['disabled-id']});
  await write('state/slang.json',{terms:[{name:'测试'}]});
  await write('state/slang-session.json',{'qq:group:123':{recent:3}});
  await write('state/owner-control.json',{policy:{enabled:true,version:'v0',groups:[{id:'1'}]},memories:[{id:'one'}]});
  await write('state/shared-memory.json',[{text:'公开'}]);
  await write('unrelated.txt','live');
  const db = new DatabaseSync(path.join(root,'state/memory-v2.sqlite'));
  db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE facts(scope,text); INSERT INTO facts VALUES ('qq:group:1','记忆')");
  t.after(async()=>{db.close(); await fs.rm(dir,{recursive:true,force:true});});
  const create = () => runArchive(root,'create');
  const restore = receipt => runArchive(root,'restore',receipt);
  return {dir,root,db,create,restore,write};
}

test('#343 本机 WAL 一致性、插件作用域、凭据过滤、恢复互通禁用、旧目录可回切', async t=>{
  const {dir,root,db,create,restore}=await fixture(t);
  const receipt=await create();
  db.exec('DELETE FROM facts');
  const restored=path.join(dir,await restore(receipt));
  const read = async rel => JSON.parse(await fs.readFile(path.join(restored,rel),'utf8'));
  assert.equal((await read('config.json')).provider.apiKey,'');
  assert.equal((await read('config.json')).provider.maxTokens,1024);
  assert.deepEqual((await read('state/extensions-state.json')).disabled,['disabled-id']);
  assert.equal((await read('state/slang.json')).terms[0].name,'测试');
  assert.equal((await read('state/slang-session.json'))['qq:group:123'].recent,3);
  assert.deepEqual((await read('state/extensions-config.json')).configs.demo,{enabled:true,groups:['1'],token:'',credentials:''});
  assert.equal((await read('slang.json'))[0].scope,'qq:group:1');
  assert.equal((await read('state/shared-memory.json'))[0].text,'公开');
  assert.equal(await fs.readFile(path.join(restored,'roles/系统.md'),'utf8'),'系统角色\n');
  const owner=await read('state/owner-control.json');
  assert.equal(owner.policy.enabled,false);
  assert.notEqual(owner.policy.version,'v0');
  assert.deepEqual(owner.memories,[{id:'one'}]);
  const snapshot = new DatabaseSync(path.join(restored,'state/memory-v2.sqlite'),{readOnly:true});
  try {assert.deepEqual([...snapshot.prepare('SELECT * FROM facts').iterate()].map(row=>({...row})),[{scope:'qq:group:1',text:'记忆'}]);}
  finally {snapshot.close();}
  assert.equal(db.prepare('SELECT COUNT(*) n FROM facts').get().n,0);
  assert.equal(await fs.readFile(path.join(root,'unrelated.txt'),'utf8'),'live');
  await assert.rejects(fs.access(path.join(restored,'unrelated.txt')));
});

test('#343 缺文件、坏包、错误校验码、路径越界和中途退出不覆盖现有数据',async t=>{
  const {dir,root,db,create,restore,write}=await fixture(t);
  const receipt=await create();
  const [id]=receipt.split(':');
  const file=path.join(dir,id,'config.json');
  await assert.rejects(restore('../data:'+receipt.split(':')[1]));
  await assert.rejects(restore(id+':'+'0'.repeat(64)));
  await fs.writeFile(file,'{}');
  await assert.rejects(restore(receipt));
  await fs.unlink(file);
  await assert.rejects(restore(receipt));
  await fs.mkdir(path.join(dir,'.partial-archive'));
  await assert.rejects(restore('.partial-archive:'+receipt.split(':')[1]));
  await write('config.json','{');
  await assert.rejects(create());
  assert.equal(await fs.readFile(path.join(root,'config.json'),'utf8'),'{');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM facts').get().n,1);
});

test('#343 写入失败和目录别名均阻断发布',async t=>{
  const {dir,root,create,restore}=await fixture(t);
  const receipt=await create();
  const write=fs.writeFile;
  try {
    fs.writeFile=async()=>{throw Error('ENOSPC');};
    await assert.rejects(restore(receipt),/ENOSPC/);
    await assert.rejects(create(),/ENOSPC/);
  } finally {fs.writeFile=write;}
  assert.equal((await fs.readdir(dir)).length,2);
  await fs.rename(path.join(root,'roles'),path.join(dir,'out'));
  await fs.symlink(path.join(dir,'out'),path.join(root,'roles'),'junction');
  await assert.rejects(create());
});

test('#343 Git v4.9.10 写入 → 5.0 本机快照与恢复后修改 → 4.9.10 再召回',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hakimi-old-archive-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:3}));
  const fixed='8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
  const git=(...args)=>execFileSync('git',['-C','../agyhakimipara',...args],{maxBuffer:64*1024*1024});
  assert.equal(git('rev-parse','v4.9.10^{commit}').toString().trim(),fixed);
  const input=git('archive',fixed,'src','package.json');
  execFileSync('tar',['-xf','-','-C',dir],{input});
  const old=await import(pathToFileURL(path.join(dir,'src/memory-sqlite.js')));
  const current=await import('../.runtime-ts/src/memory-sqlite.js');
  const root=path.join(dir,'data');
  await fs.mkdir(root);
  await fs.writeFile(path.join(root,'config.json'),'{"ownerQQ":"10001","role":"系统"}');
  const before = {scope:'qq:group:24680',content:'小明每周三练习蓝色风筝制作',category:'爱好',factKey:'风筝',importance:4};
  const query = {scope:before.scope,query:'蓝色风筝'};
  const legacy=old.createSqliteMemoryEngine({stateDir:path.join(root,'state')});
  let id;
  try {
    const added=legacy.addFact(before);
    assert.equal(added.ok,true);
    id=added.id;
  } finally {legacy.close();}
  const receipt=await runArchive(root,'create');
  const recovered=await runArchive(root,'restore',receipt);
  const stateDir=path.join(dir,recovered,'state');
  const v5=current.createSqliteMemoryEngine({stateDir});
  const updated='小明每周六练习蓝色风筝制作';
  try {
    const row=v5.recall(query).find(item=>item.id===id);
    assert.equal(row?.scope,before.scope);
    assert.equal(row?.content,before.content);
    assert.equal(row?.category,before.category);
    assert.equal(v5.updateFact({id,content:updated}).ok,true);
  } finally {v5.close();}
  const previous=old.createSqliteMemoryEngine({stateDir});
  try {
    const row=previous.recall(query).find(item=>item.id===id);
    assert.equal(row?.content,updated);
    assert.equal(row?.scope,before.scope);
    assert.equal(row?.category,before.category);
    assert.equal(row?.importance,before.importance);
    assert.equal(row?.fact_key,before.factKey);
    assert.equal(row?.visibility,'public');
  } finally {previous.close();}
});

test('#343 通过控制台子进程创建，模拟切换前硬退出，旧目录和备份均可继续使用',async t=>{
  const {dir,root}=await fixture(t);
  const {createConsoleOpsHubRoutes}=await import('../.runtime-ts/src/routes/console-ops-hub.js');
  const route=createConsoleOpsHubRoutes({ROOT:root});
  const submit=async(body,headers={})=>{
    let reply;
    const handled=await route({method:'POST',headers},{},new URL('http://localhost/api/ops/local-archive'),{
      readBody:async()=>body,sendJson:data=>{reply=data;},
    });
    assert.equal(handled,true);
    return reply;
  };
  assert.equal((await submit({mode:'create',confirm:true},{'x-agent-call':'1'})).ok,false);
  assert.equal((await submit({mode:'create'})).ok,false);
  const result=await submit({mode:'create',confirm:true});
  assert.equal(result.ok,true);
  const receipt=result.archiveResult;
  const source=new URL('../.runtime-ts/src/v5/backup-archive.js',import.meta.url).href;
  const script=[
    "import fs from 'node:fs/promises';",
    "const {runArchive}=await import(process.argv[1]);",
    "fs.rename=async()=>process.exit(57);",
    "await runArchive(process.argv[2],'restore',process.argv[3]);"
  ].join('\n');
  const run=spawnSync(process.execPath,['--input-type=module','-e',script,source,root,receipt],{timeout:20000});
  assert.equal(run.status,57,run.stderr?.toString());
  const names=await fs.readdir(dir);
  assert.ok(names.some(id=>id.startsWith('.hakimi-partial-')));
  assert.ok(!names.some(id=>id.startsWith('hakimi-recovered-')));
  const restored=await submit({mode:'restore',confirm:true,receipt});
  assert.equal(restored.ok,true);
  assert.match(restored.archiveResult,/^hakimi-recovered-/);
  assert.equal(await fs.readFile(path.join(root,'unrelated.txt'),'utf8'),'live');
});
