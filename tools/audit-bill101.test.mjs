import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { createRuntimeDb } from '../.runtime-ts/src/runtime-db.js';
import { createAccounting, createUsageLedger } from '../.runtime-ts/src/bridge/v5-lifecycle-accounting.js';

const midnight = Math.floor((Date.now()+8*3600000)/86400000)*86400000-8*3600000;
function event(turn, seq=turn, at=midnight-1) {
  return {type:'assistant/message',seq,time:at,data:{turn,step:1,usage:{
    inputTokens:100*seq,cacheReadTokens:11,cacheWriteTokens:7,outputTokens:21,reasoningTokens:5,model:'deepseek-chat',
  }}};
}
function fixture(t) {
  const stateDir=fs.mkdtempSync(join(tmpdir(),'bill101-'));
  const file=join(stateDir,'token-usage.jsonl');
  const errors=[];
  const log=(text)=>errors.push(text);
  let runtimeDb,account,ledger;
  function open(){
    runtimeDb=createRuntimeDb({stateDir,log});
    const ports={getCfg:()=>({}),getApi:()=>null,getIsAgyBackend:()=>false,
      TOKEN_USAGE_FILE:file,log,reverse:new Map([['s','group:1'],['b','group:2']]),
      learnerSessions:new Set(),getSlangLearnerSessionId:()=>'',runtimeDb};
    ledger=createUsageLedger(ports);
    account=createAccounting(ports,ledger);
  }
  open();
  const lock=new DatabaseSync(runtimeDb.dbPath);
  t.after(async()=>{
    lock.close();await runtimeDb.close();
    fs.rmSync(stateDir,{recursive:true,force:true,maxRetries:4});
  });
  return {file,lock,errors,open,close:()=>runtimeDb.close(),db:()=>runtimeDb,ledger:()=>ledger.tokenLedger,
    send:(ev,s='s')=>account.recordSessionUsage(s,ev),
    snapshot:records=>account.recordSessionSnapshot('s',{records}),
    rows:()=>lock.prepare('SELECT * FROM token_daily_rollups ORDER BY day, session_key, model').all(),
    data:()=>fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))};
}

async function eventually(condition,timeout=3800){
  const start=performance.now();
  while(!condition()&&performance.now()-start<timeout)await pause(20);
  assert.ok(condition(),'projection did not converge');
  return Math.round(performance.now()-start);
}
const turns=f=>f.rows().reduce((n,r)=>n+r.turns,0);
test('daily bills recover after a long external writer without another turn, with exact costs and dates',async t=>{
  const f=fixture(t);
  f.send(event(1));
  f.lock.exec('BEGIN IMMEDIATE');
  const raw=f.db().getRawDb();
  raw.exec('PRAGMA busy_timeout=1234');
  const started=performance.now();
  f.send(event(2,2,midnight));f.send(event(2,2,midnight));f.send(event(1),'b');
  assert.equal(f.data().length,3);
  assert.equal(raw.isTransaction,false);
  assert.equal(raw.prepare('PRAGMA busy_timeout').get().timeout,1234);
  const response=performance.now()-started;
  assert.ok(response<450);
  await pause(4800);
  assert.equal(turns(f),1);
  f.lock.exec('COMMIT');
  const recovered=await eventually(()=>turns(f)===3);
  const after=f.rows();
  assert.equal(after.length,3);
  assert.equal(after[0].day,new Date(midnight-1+28800000).toISOString().slice(0,10));
  assert.notEqual(after[0].day,after[2].day);
  assert.deepEqual(after.map(r=>[r.session_key,r.input_tokens,r.cache_read_tokens,r.cache_write_tokens,r.output_tokens,r.reasoning_tokens]),
    [['group:1',100,11,7,21,5],['group:2',100,11,7,21,5],['group:1',200,11,7,21,5]]);
  assert.deepEqual(after.map(r=>r.estimated_cost).sort(),f.data().map(r=>r.billCost).sort());
  for(let n=0;n<2;n++){
    await f.close();f.open();f.send(event(1));await pause(100);
    assert.deepEqual(f.rows(),after);
  }
  t.diagnostic(JSON.stringify({accepted:3,stored:f.data().length,turns:turns(f),response,recovered}));
});

test('receipt and daily delta roll back together, then recover after shutdown with a non-empty database',async t=>{
  const f=fixture(t);
  f.send(event(1));
  f.lock.exec("CREATE TRIGGER interrupted AFTER UPDATE ON token_daily_rollups BEGIN SELECT RAISE(ABORT,'simulated crash'); END");
  f.send(event(2));
  assert.equal(turns(f),1);
  await f.close();
  f.lock.exec('DROP TRIGGER interrupted');
  f.open();
  await eventually(()=>turns(f)===2);
  f.send(event(1,4,midnight)); // replace the first step, even across midnight
  f.snapshot([event(1,4,midnight),event(2)]);
  await eventually(()=>turns(f)===2&&f.rows().length===2);
  assert.deepEqual(f.rows().map(r=>r.input_tokens),[200,400]);
  f.ledger().compact();
  await f.close();f.open();await pause(100);
  assert.deepEqual(f.rows().map(r=>r.input_tokens),[200,400]);
});

test('failed primary append does not advance usage or prevent retry',async t=>{
  const f=fixture(t);
  const original=fs.appendFileSync;
  try{
    fs.appendFileSync=(file,...args)=>{
      if(file===f.file) throw Object.assign(Error('do not expose a private path'),{code:'ENOSPC'});
      return original(file,...args);
    };
    f.send(event(1));
  }finally{fs.appendFileSync=original;}
  assert.equal(turns(f),0);
  assert.equal(f.ledger().stats().samples,0);
  assert.ok(f.errors.length);
  assert.ok(!f.errors.join('').includes('do not expose'));
  f.send(event(1));f.send(event(1));
  assert.equal(turns(f),1);
  assert.equal(f.data().length,1);
});

test('crash windows replay the primary journal twice without recharging a turn',async t=>{
  const f=fixture(t);
  f.send(event(1));
  await f.close();
  const {spawn}=await import('node:child_process');
  const {once}=await import('node:events');
  const src=new URL('../.runtime-ts/src/',import.meta.url);
  const childScript=`
    import {createRuntimeDb} from '${src}runtime-db.js';
    import {createAccounting,createUsageLedger} from '${src}bridge/v5-lifecycle-accounting.js';
    import {dirname} from 'node:path';
    import fs from 'node:fs';
    const [file,phase,index]=process.argv.slice(1);
    const db=createRuntimeDb({stateDir:dirname(file)});
    const ports={getCfg:()=>({}),getApi:()=>null,getIsAgyBackend:()=>false,
      TOKEN_USAGE_FILE:file,log:()=>{},reverse:new Map([['s','group:1']]),learnerSessions:new Set(),
      getSlangLearnerSessionId:()=>'',runtimeDb:db};
    const usage=createUsageLedger(ports);
    const account=createAccounting(ports,usage);
    const {setTimeout:delay}=await import('node:timers/promises');
    async function drained(expected){
      const deadline=performance.now()+4000;
      while(usage.tokenLedger.stats().pendingBills>0 && performance.now()<deadline) await delay(10);
      const count=db.getRawDb().prepare('SELECT count(*) AS n FROM token_bill_receipts').get().n;
      if(usage.tokenLedger.stats().pendingBills!==0 || count!==expected) process.exit(2);
    }
    // Startup replay is batched and may yield before the new turn arrives.
    // Arm crash injection only after every pre-existing receipt is settled.
    await drained(+index-1);
    if(phase==='beforeAppend') fs.appendFileSync=()=>process.exit(17);
    const record=db.recordTokenTurn;
    db.recordTokenTurn=(...args)=>{
      if(args[2]?.id!=='s|'+index+'|1|0') process.exit(3);
      if(phase==='beforeProjection')process.exit(17);
      const ok=record(...args);
      if(phase==='afterCommit'&&ok)process.exit(17);
      return ok;
    };
    account.recordSessionUsage('s',(${event.toString()})(+index,+index,${midnight}));
    if(phase==='afterAck'){
      await drained(+index);
      process.exit(17);
    }
    process.exit(1);`;
  let expected=1;
  for(const phase of ['beforeAppend','beforeProjection','afterCommit','afterAck']){
    const worker=spawn(process.execPath,['--input-type=module','-e',childScript,f.file,phase,String(expected+1)],{stdio:'inherit',timeout:15000});
    const [code]=await once(worker,'exit');
    assert.equal(code,17,phase);
    if(phase!=='beforeAppend')expected++;
    assert.equal(f.data().length,expected,phase);
    const pending=expected-turns(f);
    assert.equal(pending,phase==='beforeProjection'?1:0);
    for(let n=0;n<2;n++){
      f.open();
      await eventually(()=>turns(f)===expected && f.ledger().stats().pendingBills===0);
      assert.equal(f.lock.prepare('SELECT count(*) n FROM token_bill_receipts').get().n,expected);
      await f.close();
    }
    t.diagnostic(JSON.stringify({phase,expected,pending,final:turns(f)}));
  }
});

test('legacy journal seeds an empty database over 500 rows; ambiguous pre-existing bills are preserved',async t=>{
  for(const existing of [true,false]){
    const f=fixture(t);
    if(existing)f.db().recordTokenTurn({inputTokens:99,at:midnight});
    await f.close();
    const lines=Array.from({length:505},(_,i)=>JSON.stringify({k:'turn',sid:'old',seq:i,t:midnight,turn:i,step:1,b:{cacheMiss:1}}));
    fs.writeFileSync(f.file,lines.join('\n')); // old log may not end with LF
    f.open();
    await eventually(()=>existing?f.errors.length>0:turns(f)===505);
    f.send(event(1));
    const count=existing?2:506;
    await eventually(()=>turns(f)===count);
    assert.equal(f.data().length,506);
    await f.close();f.open();
    await pause(260);
    assert.equal(turns(f),count);
    assert.equal(f.rows().reduce((n,r)=>n+r.input_tokens,0),existing?199:605);
  }
});

test('journal pressure preserves pending samples during compaction; rejects new samples with diagnostics',async t=>{
  const {createTokenLedger}=await import('../.runtime-ts/src/token-ledger.js');
  const f=fixture(t);
  const projection={
    apply:(row,receipt)=>f.db().recordTokenTurn(row,true,receipt),
    closed:()=>f.db().getRawDb()===null,
  };
  const ledger=createTokenLedger({file:f.file,projection,maxLines:2,log:msg=>f.errors.push(msg)});
  const send=i=>ledger.ingestEvent({sessionId:'s',event:event(i)});
  f.lock.exec('BEGIN IMMEDIATE');
  assert.equal(send(1),true);
  assert.equal(send(2),true);
  assert.equal(send(3),false);
  assert.ok(f.errors.length);
  assert.ok(ledger.compact());
  assert.equal(f.data().length,2);
  await pause(100);
  f.lock.exec('ROLLBACK');
  await eventually(()=>turns(f)===2);
  assert.equal(send(3),true);
  assert.equal(turns(f),3);
  assert.equal(f.data().filter(r=>r.k==='turn').length,1);
  await f.close();f.open();
  assert.equal(turns(f),3);
});

test('short and over-budget writer across restart, retry axis, duplicate snapshot and reset',async t=>{
  const f=fixture(t);
  f.send(event(1));
  f.lock.exec('BEGIN IMMEDIATE');
  f.send({type:'llm/retry-started',seq:2,data:{turn:1,step:1,retry:1}});
  const retry=event(1,3);
  f.send(retry);
  await pause(120);
  f.lock.exec('COMMIT');
  await eventually(()=>turns(f)===2);
  f.send(retry);
  assert.equal(f.data().length,2);
  f.lock.exec('BEGIN IMMEDIATE');
  f.send(event(2,4));
  await pause(3150);
  await f.close();
  f.open();
  assert.equal(turns(f),2);
  f.lock.exec('ROLLBACK');
  await eventually(()=>turns(f)===3);
  f.ledger().reset();
  f.db().resetTokenRollups();
  await f.close();f.open();
  assert.equal(turns(f),0);
  f.send(event(1));
  assert.equal(turns(f),1);
});

test('console reset while runtime is locked cannot erase recovery or claim success',async t=>{
  const {handleUsage}=await import('../.runtime-ts/src/v5/usage-diagnostics.js');
  const f=fixture(t);
  f.send(event(1));
  f.lock.exec('BEGIN IMMEDIATE');
  f.send(event(2));
  async function reset(){
    let ack;
    await handleUsage({
      url:new URL('http://localhost/api/tokens/reset'),req:{method:'POST',headers:{}},
      log:()=>{},tokenLedger:f.ledger(),runtimeDb:f.db(),sendJson:data=>{ack=data;},
    });
    return ack;
  }
  const t0=performance.now();
  assert.equal((await reset()).ok,false);
  assert.ok(performance.now()-t0<500);
  assert.equal(f.data().length,2);
  f.lock.exec('ROLLBACK');
  await eventually(()=>turns(f)===2);
  assert.equal((await reset()).ok,true);
  assert.equal(f.data().length,0);
  assert.equal(turns(f),0);
});

test('legacy direct recording survives a live lock beyond three seconds without an invented replay id',async t=>{
  const f=fixture(t);
  f.lock.exec('BEGIN IMMEDIATE');
  assert.equal(f.db().recordTokenTurn({inputTokens:8},true),false);
  await pause(3200);
  f.lock.exec('ROLLBACK');
  await eventually(()=>turns(f)===1,1500);
  assert.equal(f.rows()[0].input_tokens,8);
});

test('repeat sends use raw rates until display and malformed prior rows cannot erase the journal',async t=>{
  const f=fixture(t);
  for(let i=1;i<=32;i++)f.send(event(i));
  const confirmed=f.data().reduce((n,r)=>n+r.billCost,0);
  assert.ok(confirmed>0);
  assert.ok(Math.abs(f.rows()[0].estimated_cost-confirmed)<1e-10);
  await f.close();
  fs.appendFileSync(f.file,'{"k":"turn","sid":');
  f.open();
  assert.equal(f.ledger().stats().droppedLines,1);
  assert.equal(f.ledger().compact(),false);
  f.send(event(33));
  await eventually(()=>turns(f)===33);
  await f.close();f.open();
  await eventually(()=>f.ledger().stats().pendingBills===0);
  assert.equal(turns(f),33);
  assert.equal(f.ledger().stats().samples,33);
});

test('read denial cannot truncate or compact the original and failed baseline remains retriable',async t=>{
  const f=fixture(t);
  f.send(event(1));
  const body=fs.readFileSync(f.file);
  await f.close();
  const read=fs.readFileSync;
  try{
    fs.readFileSync=(file,...opts)=>{
      if(file===f.file)throw Object.assign(Error('private path'),{code:'EACCES'});
      return read(file,...opts);
    };
    f.open();
  }finally{fs.readFileSync=read;}
  assert.equal(f.ledger().stats().readBlocked,true);
  assert.throws(()=>f.ledger().reset());
  f.send(event(2));assert.equal(f.ledger().compact(),false);
  assert.deepEqual(fs.readFileSync(f.file),body);
  await f.close();f.open();
  const append=fs.appendFileSync;
  const baseline=()=>f.ledger().ingestBaseline({sessionId:'s',projection:{asOfSeq:2,tokenUsage:{inputTokens:123}}});
  try{
    fs.appendFileSync=(file,...opts)=>{
      if(file===f.file)throw Object.assign(Error('private path'),{code:'EROFS'});
      return append(file,...opts);
    };
    assert.equal(baseline(),false);
  }finally{fs.appendFileSync=append;}
  assert.equal(f.ledger().stats().baselines,0);
  assert.equal(baseline(),true);
  assert.equal(f.ledger().stats().baselines,1);
  assert.equal(turns(f),1);
});
