import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as pause} from 'node:timers/promises';
import {createRuntimeDb} from '../.runtime-ts/src/runtime-db.js';
import {createAccounting, createUsageLedger} from '../.runtime-ts/src/bridge/v5-lifecycle-accounting.js';

for (const scenario of ['idle','pending','stale']) {
  test('runtime lock does not starve billing during queue maintenance: '+scenario,async t=>{
    const stateDir=fs.mkdtempSync(join(tmpdir(),'queue109-'));
    const file=join(stateDir,'token-usage.jsonl');
    const log=()=>{};
    const runtimeDb=createRuntimeDb({stateDir,log});
    const db=runtimeDb.getRawDb();
    const writer=new DatabaseSync(runtimeDb.dbPath);
    t.after(async()=>{
      writer.close();
      await runtimeDb.close();
      fs.rmSync(stateDir,{recursive:true,force:true,maxRetries:4});
    });
    const ports={getCfg:()=>({}),getApi:()=>null,getIsAgyBackend:()=>false,
      TOKEN_USAGE_FILE:file,log,reverse:new Map([['fixture','qq:private:100']]),
      learnerSessions:new Set(),getSlangLearnerSessionId:()=>'',runtimeDb};
    const accounting=createAccounting(ports,createUsageLedger(ports));
    if(scenario!=='idle')assert.equal(runtimeDb.enqueueTask({taskType:'fixture',nowMs:1000}).ok,true);
    if(scenario==='stale')assert.equal(runtimeDb.claimNextTask({nowMs:2000}).attempts,1);
    const maintenance=()=>scenario==='stale'
      ?runtimeDb.recoverStaleRunningTasks({nowMs:200000,staleAfterMs:1000})
      :runtimeDb.claimNextTask({nowMs:200000});
    const count=()=>db.prepare('SELECT COUNT(*) n FROM token_bill_receipts').get().n;
    const timeout=db.prepare('PRAGMA busy_timeout').get().timeout;
    writer.exec('BEGIN IMMEDIATE');
    try {
      const start=performance.now();
      // Model completion is ready at the same turn as a queue poll, on the same event loop.
      const response=Promise.resolve().then(()=>{
        accounting.recordSessionUsage('fixture',{type:'assistant/message',seq:1,time:Date.now(),
          data:{turn:1,step:1,usage:{inputTokens:64,outputTokens:12,model:'synthetic'}}});
        return performance.now()-start;
      });
      let result,err;
      try{result=maintenance()}catch(error){err=error}
      const busyMs=performance.now()-start;
      const journalMs=await response;
      t.diagnostic(JSON.stringify({scenario,busyMs,journalMs,sqlite:err?.errcode??0}));
      assert.ok(journalMs<2500,'journal missed the original locked window');
      assert.ok(busyMs<100,'queue blocked the event loop');
      if(err)throw err;
      assert.equal(result,scenario==='stale'?0:null);
      assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout,timeout);
      assert.equal(db.isTransaction,false);
      assert.equal(fs.readFileSync(file,'utf8').trim().split('\n').filter(l=>JSON.parse(l).k==='turn').length,1);
      assert.equal(count(),0);
      assert.equal(maintenance(),result);
    } finally { writer.exec('ROLLBACK'); }
    if(scenario==='stale')assert.equal(maintenance(),1);
    const task=runtimeDb.claimNextTask({nowMs:200001});
    if(scenario==='idle')assert.equal(task,null);
    else assert.equal(task.attempts,scenario==='stale'?2:1);
    assert.equal(runtimeDb.claimNextTask({nowMs:200002}),null);
    const end=performance.now()+2500;
    while(!count()&&performance.now()<end)await pause(10);
    assert.equal(count(),1);
    assert.deepEqual({...db.prepare('SELECT turns,input_tokens,output_tokens FROM token_daily_rollups').get()},
      {turns:1,input_tokens:64,output_tokens:12});
  });
}
