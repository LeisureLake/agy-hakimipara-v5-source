import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createConsoleOpsHubRoutes} from '../.runtime-ts/src/routes/console-ops-hub.js';

test('#343 web preview, scoped recovery and private raw event exclusion',async t=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'hakimi-backup90-'));
  const ROOT=path.join(base,'live');
  await fs.mkdir(path.join(ROOT,'state'),{recursive:true});
  await fs.writeFile(path.join(ROOT,'config.json'),JSON.stringify({apiKey:'SECRET',folder:'C:/private',feature:false}));
  const db=new DatabaseSync(path.join(ROOT,'state/memory-v2.sqlite'));
  t.after(async()=>{db.close();await fs.rm(base,{recursive:true,force:true,maxRetries:3})});
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE raw_events(id INTEGER PRIMARY KEY, text TEXT);
    CREATE VIRTUAL TABLE raw_events_fts USING fts5(text,content='raw_events',content_rowid='id');
    CREATE TRIGGER trg_raw_events_ad AFTER DELETE ON raw_events BEGIN
      INSERT INTO raw_events_fts(raw_events_fts,rowid,text) VALUES ('delete',old.id,old.text);
    END;
    CREATE TABLE memory_facts(scope TEXT,content TEXT);
    CREATE TABLE memory_dlq(payload_json TEXT);
    INSERT INTO raw_events VALUES(1,'sensitiveoriginal');
    INSERT INTO raw_events_fts(raw_events_fts) VALUES('rebuild');
    INSERT INTO memory_dlq VALUES('sensitiveoriginal');
    INSERT INTO memory_facts VALUES('group:42','synthetic');`);
  const route=createConsoleOpsHubRoutes({ROOT});
  async function run(mode,receipt,categories){
    let result;
    await route({method:'POST',headers:{}},{},new URL('http://localhost/api/ops/local-archive'),{
      readBody:async()=>({mode,confirm:true,receipt,categories}),sendJson:v=>{result=v}});
    return result;
  }
  assert.equal((await run('create','',['raw'])).ok,false);
  const {archiveResult:receipt}=await run('create','',['memory','config']);
  const dir=path.join(base,receipt.split(':')[0]);
  const preview=await run('preview',receipt,['memory']);
  assert.match(preview.archiveResult,/来源 .*长期与共享记忆/);
  assert.doesNotMatch(preview.archiveResult,/SECRET|private|synthetic|sensitiveoriginal/);
  assert.equal((await fs.readdir(base)).length,2);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'config.json'),'utf8')),{apiKey:'',folder:'',feature:false});
  const bytes=await fs.readFile(path.join(dir,'state/memory-v2.sqlite'));
  assert.ok(!bytes.includes('sensitiveoriginal'));
  const restored=path.join(base,(await run('restore',receipt,['memory'])).archiveResult);
  await assert.rejects(fs.access(path.join(restored,'config.json')));
  const copy=new DatabaseSync(path.join(restored,'state/memory-v2.sqlite'),{readOnly:true});
  try {
    assert.equal(copy.prepare('SELECT scope FROM memory_facts').get().scope,'group:42');
    assert.equal(copy.prepare("SELECT count(*) n FROM raw_events_fts WHERE raw_events_fts MATCH 'sensitiveoriginal'").get().n,0);
    assert.equal(copy.prepare('SELECT count(*) n FROM memory_dlq').get().n,0);
  } finally {copy.close()}
  assert.equal(db.prepare('SELECT count(*) n FROM raw_events').get().n,1);
  await fs.writeFile(path.join(dir,'config.json'),'{}');
  assert.equal((await run('preview',receipt,['memory'])).ok,false);
  assert.equal((await run('restore',receipt,['memory'])).ok,false);
  assert.equal((await fs.readdir(base)).length,3);
  const raw=await run('create','',['memory','raw']);
  const rawFile=path.join(base,raw.archiveResult.split(':')[0],'state/memory-v2.sqlite');
  assert.ok((await fs.readFile(rawFile)).includes('sensitiveoriginal'));
});
