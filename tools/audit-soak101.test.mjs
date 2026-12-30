import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {summarizeRecovery} from './soak93.mjs';
import {summarize} from './soak-report89.mjs';
import {aggregate} from './soak91.mjs';

test('reject missing queue, incomplete cancellation, stale rollup and duplicate replies',()=>{
 const recovery={sessions:1,queued:1,running:1,remaining:0,scheduleMs:4,replayMs:120,roundTripMs:350,
  billTurns:1,inputs:64,outputs:12,cancelled:1,confirmed:1,duplicates:0};
 assert.throws(()=>summarizeRecovery([{seq:1}]),assert.AssertionError);
 for(const change of [{sessions:0},{running:0},{queued:0},{remaining:1},{cancelled:0},{confirmed:0},{duplicates:1},
  {scheduleMs:-1},{billTurns:2},{inputs:128},{outputs:0},{replayMs:NaN},{roundTripMs:50}]){
  assert.throws(()=>summarizeRecovery([{seq:1,recovery:{...recovery,...change}}]),assert.AssertionError);
 }
 const idle={sessions:1,queued:0,running:0,scheduleMs:4};
 assert.equal(summarizeRecovery([{seq:1,recovery},{seq:2,recovery:idle}]).cycles,1);
 assert.throws(()=>summarizeRecovery([{seq:2,recovery:{...idle,queued:1}}]),assert.AssertionError);
});

test('isolated mixed bridge accepts one queued turn, cancels, commits daily settings and replays two locked stores',t=>{
 const output=execFileSync(process.execPath,['tools/bench-lite86.mjs'],{encoding:'utf8',timeout:45000,
  env:{...process.env,HAKIMI_IO_PROFILE:'',HAKIMI_SOAK89_SECONDS:'10',HAKIMI_SOAK89_STOP:'',
   HAKIMI_IDLE91:'0',HAKIMI_MIXED93:'1',HAKIMI_RECOVERY101:'1',HAKIMI_SOAK89_INTERVAL:'10',LITE86_ROUNDS:'1',LITE86_SAMPLES:'4'}});
 const report=summarize(output);
 assert.ok(report.complete&&!report.continuous72h);
 assert.equal(report.replies,4);
 const rows=output.trim().split(/\r?\n/).map(line=>JSON.parse(line)).filter(r=>r.event==='sample');
 const {recovery}=aggregate(rows,true);
 assert.equal(recovery.cycles,1);
 assert.equal(recovery.queuedPeak,1);
 assert.equal(recovery.cancelled,1);
 assert.equal(recovery.confirmed,1);
 assert.equal(recovery.duplicates,0);
 assert.doesNotMatch(output,/access_token|900001|900002|USERPROFILE|Users|codex|sampleStop|sampleQueued|sampleRetry|fixture-only|\.jsonl|\.md/);
 t.diagnostic(JSON.stringify(recovery));
});
