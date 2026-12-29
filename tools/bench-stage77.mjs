// Local comparison only. Equivalent trees, fresh destination on each pass.
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { copyToStage, copyTreeSafeSync } from '../.runtime-ts/src/v5/update-io.js';

const root=fs.mkdtempSync(join(os.tmpdir(),'bench-stage77-'));
const src=join(root,'source');
const files=128;
const payload=Buffer.alloc(128*1024,0x27);
const samples=[];
try {
  fs.mkdirSync(src);
  for(let n=0;n<files;n++) fs.writeFileSync(join(src,String(n)),payload);
  for (const mode of ['sync','async','async','sync','sync','async']) {
    const dst=join(root,'run-'+samples.length);
    let last=performance.now(),peak=0,ticks=0;
    function sample(){
      const now=performance.now();
      peak=Math.max(peak,now-last);
      last=now;
      ticks++;
    }
    const heartbeat=setInterval(sample,2);
    let elapsed;
    try {
      await delay(8);
      const start=performance.now();
      last=start;
      ticks=peak=0;
      if(mode==='sync') copyTreeSafeSync(src,dst,{guardRoot:root});
      else await copyToStage(src,dst,root);
      elapsed=performance.now()-start;
      sample();
    } finally { clearInterval(heartbeat); }
    assert.equal(fs.readdirSync(dst).length,files);
    for(let n=0;n<files;n++) assert.ok(payload.equals(fs.readFileSync(join(dst,String(n)))));
    samples.push({mode,elapsedMs:+elapsed.toFixed(2),peakGapMs:+peak.toFixed(2),heartbeats:ticks-1});
  }
  const median = (mode,key)=>samples.filter(x=>x.mode===mode).map(x=>x[key]).sort((a,b)=>a-b)[1];
  console.log(JSON.stringify({files,bytes:files*payload.length,samples,median:['sync','async'].map(mode=>({
    mode,elapsedMs:median(mode,'elapsedMs'),peakGapMs:median(mode,'peakGapMs'),
  }))},null,2));
} finally { fs.rmSync(root,{recursive:true,force:true,maxRetries:3}); }
