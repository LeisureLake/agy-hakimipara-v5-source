import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import child from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {inspectAudio,uniqueLibraryPath,cleanupTemp} from '../.runtime-ts/src/voice-core.js';

function wav(samples=800) {
  const bytes=Buffer.alloc(44+samples*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(8000,24);bytes.writeUInt32LE(16000,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
  bytes.write('data',36);bytes.writeUInt32LE(samples*2,40);
  return bytes;
}
async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'voice122-'));
  const spawn=child.spawn, previous=process.env.FFPROBE_PATH;
  delete process.env.FFPROBE_PATH;
  let calls=0;
  child.spawn=(...args)=>{calls++;return spawn(...args)};
  syncBuiltinESMExports();
  t.after(async()=>{
    child.spawn=spawn;syncBuiltinESMExports();
    if(previous!==undefined)process.env.FFPROBE_PATH=previous;
    await rm(dir,{recursive:true,force:true,maxRetries:4});
  });
  const file=uniqueLibraryPath(dir,'voice.wav');
  await writeFile(file,wav());
  assert.notEqual(file,uniqueLibraryPath(dir,'voice.wav'));
  return {file,count:()=>calls};
}
test('canonical PCM speech avoids child processes and still checks duration, size and cancellation',async t=>{
  const {file,count}=await fixture(t);
  const info=await inspectAudio(file);
  assert.equal(info.duration,0.1);
  assert.equal(info.codec,'pcm_s16le');
  assert.equal(info.channels,1);
  assert.equal(info.sampleRate,8000);
  assert.equal((await inspectAudio(file,{maxSeconds:0.05})).ok,false);
  assert.equal((await inspectAudio(file,{maxBytes:100})).ok,false);
  await assert.rejects(inspectAudio(file,{signal:AbortSignal.abort()}),{name:'AbortError'});
  cleanupTemp(file,true);
  assert.equal((await inspectAudio(file)).ok,false);
  assert.equal(count(),0);
});
test('noncanonical headers and custom probes retain the full probe path',async t=>{
  const {file,count}=await fixture(t);
  await inspectAudio(file,{ffprobePath:join(tmpdir(),'missing-probe-122')});
  assert.equal(count(),1);
  for(const field of [0,4,8,12,16,20,22,24,28,32,34,36,40]){
    const data=wav();
    data[field]=0;
    await writeFile(file,data);
    const before=count();
    await inspectAudio(file);
    assert.equal(count(),before+1,'field '+field);
  }
});
