import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs,{readFileSync} from 'node:fs';
import {installSlowMonitor} from './slow-io89.mjs';

test('monitor preserves builtin bindings, native methods and exception identity without capturing arguments',()=>{
 const old=fs.readFileSync,native=fs.realpathSync.native;
 const monitor=installSlowMonitor(0);
 try{
  assert.equal(readFileSync,fs.readFileSync);
  assert.equal(typeof fs.realpathSync.native,'function');
  assert.equal(fs.realpathSync.native('.'),native('.'));
  assert.throws(()=>readFileSync('PRIVATE_MARKER_DO_NOT_LOG'),{code:'ENOENT'});
  assert.ok(readFileSync(import.meta.filename).length);
  const s=monitor.snapshot();
  assert.ok(s.slow>=3);assert.ok(s.failures>=1);
  assert.doesNotMatch(JSON.stringify(s),/PRIVATE_MARKER|audit-slow|Users|codex|ENOENT/);
  assert.equal(monitor.snapshot().calls,0);
 }finally{monitor.stop();monitor.stop()}
 assert.equal(readFileSync,old);assert.equal(fs.realpathSync.native,native);
});
test('fast calls count without stack capture, invalid thresholds rejected',()=>{
 for(const n of [-1,NaN,Infinity])assert.throws(()=>installSlowMonitor(n));
 const monitor=installSlowMonitor(60000);
 try{fs.existsSync('.');const s=monitor.snapshot();assert.ok(s.calls>=1);assert.equal(s.slow,0);assert.deepEqual(s.top,[])}
 finally{monitor.stop()}
});

import {summarize} from './soak-report89.mjs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';

test('slow stack attribution is limited to recognized runtime modules',async()=>{
 const entry=process.argv[1];
 process.argv[1]=resolve('.runtime-ts/src/bridge.js');
 const monitor=installSlowMonitor(0);
 try{
  const {inlineConsoleStyles}=await import('../.runtime-ts/src/v5/console-sections.js');
  monitor.snapshot();
  assert.throws(()=>inlineConsoleStyles('<script></script><link rel="stylesheet" href="/styles/base.css">',resolve('PRIVATE_MARKER_DO_NOT_LOG')));
  const row=monitor.snapshot();
  assert.ok(row.top.some(r=>r.source.startsWith('src/v5/console-sections.js:')&&r.failed===1));
  assert.doesNotMatch(JSON.stringify(row),/PRIVATE_MARKER|Users|codex/);
 }finally{monitor.stop();process.argv[1]=entry}
});

test('isolated bridge survives reconnects and short or discontinuous runs cannot satisfy 72h',()=>{
 const log=execFileSync(process.execPath,['tools/bench-lite86.mjs'],{encoding:'utf8',timeout:45000,
  env:{...process.env,HAKIMI_IO_PROFILE:'',HAKIMI_SOAK89_SECONDS:'2',HAKIMI_SOAK89_STOP:'',
   HAKIMI_SOAK89_INTERVAL:'1',LITE86_ROUNDS:'1',LITE86_SAMPLES:'1'}});
 const report=summarize(log);
 assert.ok(report.complete&&report.calls>0&&report.replies>=1);
 assert.equal(report.continuous72h,false);
 const lines=log.trim().split('\n');
 assert.equal(summarize(lines.slice(0,-1).join('\n')).complete,false);
 assert.throws(()=>summarize([lines[0],lines[1],lines[1]].join('\n')));
 assert.doesNotMatch(log,/access_token|900001|900002|USERPROFILE|Users|codex|\/status/);
});
