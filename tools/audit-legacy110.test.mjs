import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { createRuntimeDb } from '../.runtime-ts/src/runtime-db.js';
import { createAccounting, createUsageLedger } from '../.runtime-ts/src/bridge/v5-lifecycle-accounting.js';

function open(stateDir) {
  const runtimeDb = createRuntimeDb({stateDir});
  const ports = {runtimeDb,TOKEN_USAGE_FILE:join(stateDir,'token-usage.jsonl'),log:()=>{},getCfg:()=>({}),
    getApi:()=>null,getIsAgyBackend:()=>false,reverse:new Map([['s','qq:group:110']]),
    learnerSessions:new Set(),getSlangLearnerSessionId:()=>''};
  const state = createUsageLedger(ports);
  const account = createAccounting(ports,state);
  const event = {type:'assistant/message',time:1704067200123,data:{usage:{input_tokens:17,output_tokens:3}}};
  return {runtimeDb,ledger:state.tokenLedger,send:()=>account.recordSessionUsage('s',event),
    snapshot:()=>account.recordSessionSnapshot('s',{records:[event,event]})};
}

function fixture(t) {
  const dir = fs.mkdtempSync(join(tmpdir(),'legacy110-'));
  const writer = createRuntimeDb({stateDir:dir});
  const db = writer.getRawDb();
  let live;
  t.after(async()=>{
    if (db.isTransaction) db.exec('ROLLBACK');
    await live?.runtimeDb.close();
    await writer.close();
    await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:4});
  });
  const totals = ()=>db.prepare('SELECT turns,input_tokens,output_tokens FROM token_daily_rollups').all()
    .map(r=>[r.turns,r.input_tokens,r.output_tokens]);
  return {db,dir,totals,start:()=>live=open(dir)};
}

test('unindexed real-time bills survive abrupt exit, replay and compaction without inflating snapshots',async t=>{
  const f=fixture(t);
  f.db.exec('BEGIN IMMEDIATE');
  const base=new URL('../.runtime-ts/src/',import.meta.url);
  const child = `
    import {join} from 'node:path';
    import {createRuntimeDb} from '${base}runtime-db.js';
    import {createUsageLedger,createAccounting} from '${base}bridge/v5-lifecycle-accounting.js';
    ${open.toString()}
    const app=open(process.argv[1]);
    app.send();app.send();
    process.exit(0);
  `;
  execFileSync(process.execPath,['--input-type=module','-e',child,f.dir],{windowsHide:true,timeout:12000});
  assert.deepEqual(f.totals(),[]);
  const app=f.start();
  assert.equal(app.ledger.stats().pendingBills,2);
  assert.equal(app.ledger.compact(),true);
  app.snapshot();
  assert.equal(app.ledger.stats().samples,0);
  f.db.exec('ROLLBACK');
  const until=performance.now()+4500;
  while(app.ledger.stats().pendingBills && performance.now()<until) await pause(15);
  assert.deepEqual(f.totals(),[[2,34,6]]);
  await app.runtimeDb.close();
  const next=f.start();
  next.snapshot();
  assert.deepEqual(f.totals(),[[2,34,6]]);
  assert.equal(next.ledger.compact(),true);
  assert.equal(fs.readFileSync(next.ledger.file,'utf8'),'');
  await next.runtimeDb.close();
  f.start();
  assert.deepEqual(f.totals(),[[2,34,6]]);
});

test('failed journal append cannot charge, failed compaction retains pending and reset cancels it',async t=>{
  const f=fixture(t);
  const app=f.start();
  const append=fs.appendFileSync,rename=fs.renameSync;
  const fail=()=>{throw Error('injected')};
  try { fs.appendFileSync=fail;app.send(); } finally { fs.appendFileSync=append; }
  assert.deepEqual(f.totals(),[]);
  f.db.exec('BEGIN IMMEDIATE');
  app.send();
  try { fs.renameSync=fail;assert.equal(app.ledger.compact(),false); } finally { fs.renameSync=rename; }
  assert.equal(app.ledger.stats().pendingBills,1);
  app.ledger.reset();
  f.db.exec('ROLLBACK');
  await app.runtimeDb.close();
  const restarted=f.start();
  assert.equal(restarted.ledger.stats().pendingBills,0);
  assert.deepEqual(f.totals(),[]);
});

test('an invalid receipt cannot bill or overwrite the journal',async t=>{
  const f=fixture(t);
  const file=join(f.dir,'token-usage.jsonl');
  const line=JSON.stringify({k:'bill',id:'s|1|1|0',row:{turns:1}})+'\n';
  fs.writeFileSync(file,line);
  const app=f.start();
  assert.equal(app.ledger.stats().droppedLines,1);
  assert.equal(app.ledger.compact(),false);
  assert.equal(fs.readFileSync(file,'utf8'),line);
  assert.deepEqual(f.totals(),[]);
});
