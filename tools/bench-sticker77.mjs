// Exercise a cold burst and repeated hits using local synthetic bytes. No external service.
import {createStickerLibraryRuntime} from '../.runtime-ts/src/bridge/sticker-library-runtime.js';
import {performance} from 'node:perf_hooks';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mock} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const root=fs.mkdtempSync(join(tmpdir(),'sticker-load77-'));
async function measure(keys) {
  const user=join(root,'user'+keys);
  fs.mkdirSync(user);
  const bytes=128*1024;
  const parallel=512, rounds=12;
  for(let i=0;i<keys;i++) fs.writeFileSync(join(user,i+'.png'),Buffer.alloc(bytes,i));
  const runtime=createStickerLibraryRuntime({cfg:{},builtinStickersDir:root,userStickersDir:user,maxMediaBytes:bytes});
  const read=fs.promises.readFile;
  let reads=0,heartbeat=0,hits=0;
  const latencies=[];
  mock.method(fs.promises,'readFile',async(file,...args)=>{
    reads++;
    await delay(25);
    return read(file,...args);
  });
  const count=setInterval(()=>heartbeat++,2);
  let coldTicks=0;
  try {
    for(let r=0;r<rounds;r++){
      const t=performance.now();
      await Promise.all(Array.from({length:parallel},async(_,i)=>{
        const key=i%keys;
        const result=await runtime.readStickerImageBuffer({url:'local://'+key+'.png'});
        assert.equal(result.buffer.length,bytes);
        assert.equal(result.buffer[bytes-1],key);
        if(result.fromCache) hits++;
      }));
      latencies.push(performance.now()-t);
      if(!r) coldTicks=heartbeat;
    }
  } finally {
    clearInterval(count);
    mock.restoreAll();
  }
  const capacity=24;
  assert.equal(reads,keys+Math.max(0,keys-capacity)*(rounds-1));
  assert.equal(hits,Math.min(keys,capacity)*(parallel/keys)*(rounds-1));
  assert.ok(coldTicks>0);
  const warm=latencies.slice(1).sort((a,b)=>a-b);
  return {keys,parallel,rounds,requests:rounds*parallel,reads,hits,delayMs:25,coldTicks,
    coldMs:+latencies[0].toFixed(2),medianWarmBatchMs:+warm[Math.floor(warm.length/2)].toFixed(2)};
}
try {
  console.log(JSON.stringify([await measure(16),await measure(32)],null,2));
} finally {
  fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
}
