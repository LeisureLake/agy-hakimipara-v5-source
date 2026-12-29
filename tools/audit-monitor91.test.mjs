import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {aggregate} from './soak91.mjs';
import {installSlowMonitor} from './slow-io89.mjs';

test('periodic faults counted per source and code, without paths or stale counts',()=>{
 const m=installSlowMonitor(60000,{errors:true});
 try{
  for(let n=0;n<3;n++)assert.throws(()=>fs.readFileSync('PRIVATE_MARKER_MISSING_91'),{code:'ENOENT'});
  const sample=m.snapshot();
  assert.equal(sample.faults['other readFileSync ENOENT'],3);
  assert.ok(!JSON.stringify(sample).includes('PRIVATE_MARKER'));
  assert.deepEqual(m.snapshot().faults,{});
  const rows=Array.from({length:5},(_,seq)=>({seq,io:sample,rssMiB:2,heapMiB:1,handles:4,workers:1,
   lagP95ms:10,lagP99ms:11,lagMaxMs:seq===2?120:12,reconnects:1}));
  const report=aggregate(rows);
  assert.deepEqual(report.breaches,[2]);
  assert.equal(report.faults['other readFileSync ENOENT'],15);
  assert.equal(report.reconnects,5);
 }finally{m.stop()}
});
