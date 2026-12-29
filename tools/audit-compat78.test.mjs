import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRuntimeDb} from '../.runtime-ts/src/runtime-db.js';
import {createMemeWikiStore} from '../.runtime-ts/src/meme-wiki-store.js';
import {createCompanionStateManager} from '../.runtime-ts/src/companion-state.js';

// Compare real legacy readers and writers. Pin unfiltered blobs so a local copy
// with modified behavior cannot silently become the oracle.
const blobs = {
  'md-to-plain':'c0922a2c86f50a084a4133da8d0d82c13cfd68f1',
  'turn-micro-tactics':'a7ed815982e9f3139223ffcf3752b0470337ecdd',
  'runtime-db':'76c45af0a03a854fe3668d327e0536e7ddb5afbf',
  'companion-state':'2d329deb4fdde1adeb8777fd62d558ca230f69b9',
  'autonomy-v20':'33096b848db39c6f10982890bb08d3f4f9def095',
  'meme-wiki-store':'b31013dce3ea89f57ab3281334e51d0c8e1aff05',
  'sensitive':'8306fa89cddae126738c7876fb498c05033ffa19',
  'slang-packs':'fbecd2c124b57af3348b936794256ad54997d6d1',
  'slang-learner':'748059200e647022ce3ede36dc6d98b60ae5ea42',
};
const source = name => new URL('../compat/src/'+name+'.js',import.meta.url);
for (const [name,hash] of Object.entries(blobs)) {
  const bytes = fs.readFileSync(source(name));
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),hash,name);
}
const legacy = {
  ...(await import(source('runtime-db'))),
  ...(await import(source('meme-wiki-store'))),
  ...(await import(source('companion-state'))),
};
const current={createRuntimeDb,createMemeWikiStore,createCompanionStateManager};
const at=Date.UTC(2026,5,10,12);
function workspace(t) {
  const stateDir=fs.mkdtempSync(join(tmpdir(),'hp-store78-'));
  t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true,maxRetries:5}));
  return {stateDir,seedBuiltin:false,now:()=>at};
}
function withStore(open,opts,work) {
  const store=open(opts);
  try { return work(store); } finally { store.close(); }
}
function session(text) {
  return {unread:[{seq:3,messageId:'9007199254740993',text}],lastIncomingAt:at,
    wakeConfig:{noActionCount:2},futureField:{nested:[null,'多行\n🙂',false]}};
}
for (const [label,first,second] of [['4→5→4',legacy,current],['5→4→5',current,legacy]]) {
  test(label+' session snapshots, metadata, pruning and failed batch rollback',t=>{
    const opts=workspace(t);
    const group=session('group'), privateChat=session('private'), next=session('updated');
    const conversations={'group:12345':group,'private:23456':privateChat};
    const meta={version:2,offsets:{'group:12345':3},optional:null};
    withStore(first.createRuntimeDb,opts,db=>{
      assert.equal(db.upsertSessionStatesBatch(conversations,meta,at),2);
    });
    withStore(second.createRuntimeDb,opts,db=>{
      const snapshot=db.loadAllSessionStates();
      assert.deepEqual(snapshot,{meta,conversations,count:2,updatedAt:at});
      // Fault after UPSERT and pruning, immediately before publishing metadata.
      const sql=db.getRawDb();
      sql.exec("CREATE TEMP TRIGGER reject_meta BEFORE UPDATE ON runtime_meta BEGIN SELECT RAISE(ABORT,'injected'); END;");
      assert.equal(db.upsertSessionStatesBatch({'group:12345':next},{version:3},at+1),0);
      assert.deepEqual(db.loadAllSessionStates(),snapshot);
      sql.exec('DROP TRIGGER reject_meta');
      assert.equal(db.upsertSessionStatesBatch({'group:12345':next},null,at+2,{pruneMissing:false}),1);
    });
    withStore(first.createRuntimeDb,opts,db=>{
      assert.deepEqual(db.loadAllSessionStates(),{meta,conversations:{...conversations,'group:12345':next},count:2,updatedAt:at+2});
      assert.equal(db.upsertSessionStatesBatch({'private:23456':privateChat},meta,at+3),1);
      assert.equal(db.getSessionState('group:12345'),null);
      assert.equal(db.getRawDb().prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    });
  });

  test(label+' daily rollups preserve Beijing midnight, session filters, cache counters and fractional costs',t=>{
    const opts=workspace(t);
    const midnight=Date.UTC(2026,5,10,16);
    t.mock.method(Date,'now',()=>midnight+1000);
    const row={sessionKey:'group:12345',model:'local-fixture',inputTokens:75,cacheReadTokens:25,
      cacheWriteTokens:3,outputTokens:11,reasoningTokens:7,estimatedCost:0.000127};
    const filter={sessionKey:row.sessionKey,days:2};
    const before=withStore(first.createRuntimeDb,opts,db=>{
      for(const ts of [midnight-1,midnight]) db.recordTokenTurn({...row,at:ts});
      db.recordTokenTurn({...row,sessionKey:'private:12345',inputTokens:200,at:midnight});
      return db.queryDailyBill(filter);
    });
    const after=withStore(second.createRuntimeDb,opts,db=>{
      assert.deepEqual(db.queryDailyBill(filter),before);
      assert.deepEqual(before.days.map(x=>x.day),['2026-06-11','2026-06-10']);
      assert.equal(before.totals.turns,2);
      assert.equal(before.totals.cacheHitRatePct,25);
      assert.equal(db.queryDailyBill({days:1}).totals.turns,2);
      db.recordTokenTurn({...row,at:midnight+1});
      return db.queryDailyBill(filter);
    });
    withStore(first.createRuntimeDb,opts,db=>{
      assert.deepEqual(db.queryDailyBill(filter),after);
      assert.equal(after.days[0].cacheWriteTokens,6);
      assert.equal(after.days[0].reasoningTokens,14);
      assert.equal(after.totals.estimatedCost,0.000381);
      assert.equal(after.totals.turns,3);
    });
  });

  test(label+' leased tasks survive restart, deduplication, expiry and retry deadlines',t=>{
    const opts=workspace(t);
    const task={lane:'fast',taskType:'fixture',scope:'private:12345',dedupeKey:'only-one',
      payload:{seq:2,note:'遗留任务'},maxAttempts:3,nowMs:at};
    const id=withStore(first.createRuntimeDb,opts,db=>{
      const {id}=db.enqueueTask(task);
      assert.equal(db.claimNextTask({lane:'fast',nowMs:at}).id,id);
      return id;
    });
    const ready=withStore(second.createRuntimeDb,opts,db=>{
      assert.deepEqual(db.enqueueTask(task),{ok:true,id,deduplicated:true});
      assert.equal(db.recoverStaleRunningTasks({staleAfterMs:1000,nowMs:at+1000}),0);
      assert.equal(db.recoverStaleRunningTasks({staleAfterMs:1000,nowMs:at+1001}),1);
      assert.equal(db.claimNextTask({lane:'slow',nowMs:at+1001}),null);
      const claimed=db.claimNextTask({lane:'fast',nowMs:at+1001});
      assert.equal(claimed.attempts,2);
      assert.deepEqual(claimed.payload,task.payload);
      const failed=db.failTask(id,'fixture',{nowMs:at+1001,backoffBaseMs:1500});
      assert.deepEqual(failed,{requeued:true,dead:false,nextRunAt:at+4001});
      return failed.nextRunAt;
    });
    withStore(first.createRuntimeDb,opts,db=>{
      assert.equal(db.claimNextTask({lane:'fast',nowMs:ready-1}),null);
      assert.equal(db.claimNextTask({lane:'fast',nowMs:ready}).attempts,3);
      assert.deepEqual(db.failTask(id,'exhausted',{nowMs:ready}),{requeued:false,dead:true});
      assert.equal(db.getQueueStats().fast.failed,1);
      assert.equal(db.claimNextTask({lane:'fast',nowMs:ready+100000}),null);
    });
  });

  test(label+' exact and escaped wiki terms remain readable after a case-insensitive update',t=>{
    const opts=workspace(t);
    const seed=withStore(first.createMemeWikiStore,opts,db=>{
      assert.deepEqual(db.importMemeWikiBatch([{title:'Sky_50%',definition:'旧含义',example:'示例'},
        {term:'skyX50mm',meaning:'无关内容'}]),{imported:2,skipped:0});
      return db.lookupMemeWiki('sky_50%');
    });
    const changed=withStore(second.createMemeWikiStore,opts,db=>{
      assert.deepEqual(db.lookupMemeWiki('Sky_50%'),seed);
      assert.equal(seed.length,1);
      assert.deepEqual(db.importMemeWikiBatch({'SKY_50%':{meaning:'新含义',usage:'新用法'}},{source:'manual'}),{imported:1,skipped:0});
      return db.lookupMemeWiki('sky_50%');
    });
    withStore(first.createMemeWikiStore,opts,db=>{
      assert.equal(db.count(),2);
      assert.deepEqual(db.lookupMemeWiki('Sky_50%'),changed);
      assert.equal(changed[0].meaning,'新含义');
    });
  });

  test(label+' companion checkpoint, mood and real activity are stable across reloads',t=>{
    const opts=workspace(t);
    const a=first.createCompanionStateManager(opts);
    a.setMood({valence:24,arousal:62,reason:'记录一'});
    a.recordRealActivity({activity:'翻书',source:'fixture'});
    const before=a.getSnapshot();
    const b=second.createCompanionStateManager(opts);
    assert.deepEqual(b.getSnapshot(),before);
    const after=b.setMood({valence:-17,arousal:47,reason:'记录二'});
    assert.notDeepEqual(before.mood,after.mood);
    assert.deepEqual(first.createCompanionStateManager(opts).getSnapshot(),after);
  });
}

test('legacy writer exits mid-transaction, new reader sees only committed state and can write back',t=>{
  const opts=workspace(t);
  const run=spawnSync(process.execPath,['--input-type=module','-e',`
    import {createRuntimeDb} from ${JSON.stringify(source('runtime-db').href)};
    const db=createRuntimeDb({stateDir:process.argv[1]});
    db.upsertSessionState('private:12345',{value:1});
    db.getRawDb().exec('BEGIN IMMEDIATE');
    db.upsertSessionState('private:12345',{value:2});
    process.exit(23);
  `,opts.stateDir],{timeout:15000,windowsHide:true,encoding:'utf8'});
  assert.equal(run.status,23,run.stderr);
  withStore(createRuntimeDb,opts,db=>{
    assert.deepEqual(db.getSessionState('private:12345'),{value:1});
    assert.equal(db.upsertSessionState('private:12345',{value:3}),true);
  });
  withStore(legacy.createRuntimeDb,opts,db=>assert.deepEqual(db.getSessionState('private:12345'),{value:3}));
});

test('companion publication failure leaves old bytes, preserves other writers and permits retry',t=>{
  const opts=workspace(t);
  const file=join(opts.stateDir,'companion-state.json');
  const other=join(opts.stateDir,'unrelated.tmp');
  fs.writeFileSync(other,'retain');
  const manager=createCompanionStateManager(opts);
  manager.setMood({valence:7});
  const original=fs.readFileSync(file);
  const rename=fs.renameSync;
  const fail=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file) throw Object.assign(new Error('locked'),{code:'EBUSY'});
    return rename(from,to);
  });
  assert.equal(manager.setMood({valence:45}).mood.valence,45);
  assert.ok(fail.mock.callCount()>0);
  fail.mock.restore();
  assert.deepEqual(fs.readFileSync(file),original);
  assert.deepEqual(fs.readdirSync(opts.stateDir).sort(),['companion-state.json','unrelated.tmp']);
  assert.equal(fs.readFileSync(other,'utf8'),'retain');
  manager.setMood({valence:21});
  assert.equal(legacy.createCompanionStateManager(opts).getState().valence,21);
});
