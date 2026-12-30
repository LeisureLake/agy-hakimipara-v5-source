import test from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {summarize} from './soak-report89.mjs';
import {aggregate} from './soak91.mjs';
import {summarizeWork} from './soak93.mjs';

test('mixed observation rejects silently omitted work, stale token totals and incomplete batches',()=>{
 assert.throws(()=>summarizeWork([]),assert.AssertionError);
 const full={seq:1,promptTokens:4097,tokenMs:2,roleMs:60,roleCards:64,consoleMs:8};
 const small={...full,seq:2,promptTokens:4098,roleCards:16};
 assert.deepEqual(summarizeWork([full,small]),{
  tokenFallbacks:2,roleCards:80,tokenPeakMs:2,rolePeakMs:60,consolePeakMs:8,
 });
 for(const change of [{promptTokens:4097},{roleCards:15},{tokenMs:NaN},{consoleMs:undefined},{roleMs:-1}]){
  assert.throws(()=>summarizeWork([full,{...small,...change}]),assert.AssertionError);
 }
});

test('offline bridge serves QQ during role creation, replacement and fresh token fallback',t=>{
 const output=execFileSync(process.execPath,['tools/bench-lite86.mjs'],{encoding:'utf8',timeout:45000,
  env:{...process.env,HAKIMI_IO_PROFILE:'',HAKIMI_SOAK89_SECONDS:'4',HAKIMI_SOAK89_STOP:'',
   HAKIMI_IDLE91:'0',HAKIMI_MIXED93:'1',HAKIMI_SOAK89_INTERVAL:'2',LITE86_ROUNDS:'1',LITE86_SAMPLES:'4'}});
 const report=summarize(output);
 assert.ok(report.complete&&!report.continuous72h);
 assert.equal(report.replies,8);
 const rows=output.trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.event==='sample');
 const result=aggregate(rows,true);
 assert.equal(result.tokenFallbacks,2);
 assert.equal(result.roleCards,80);
 assert.equal(result.reconnects,2);
 assert.doesNotMatch(output,/access_token|900001|900002|USERPROFILE|Users|codex|\/status|\.jsonl|\.md/);
 t.diagnostic(JSON.stringify({...summarizeWork(rows),replyP95ms:report.peaks.replyP95ms,overBudget:report.overBudget}));
});
