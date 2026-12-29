// Optional integration check requiring ffmpeg on PATH. Use only a synthetic silent fixture.
import { processAudioVolume } from '../.runtime-ts/src/voice-core.js';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';

const dir = await mkdtemp(join(tmpdir(),'voice76-'));
try {
  const input = join(dir,'silence.unavailable');
  const options = { volume:0.5, tmpDir:dir };
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','0.1','-f','wav',input]);
  const original = await readFile(input);
  const result = await processAudioVolume(input,options);
  assert.match(result.path,/\.wav$/i);
  assert.equal((await readFile(result.path)).subarray(0,4).toString(),'RIFF');
  assert.deepEqual(await readFile(input),original);
  const bad = join(dir,'invalid.wav');
  await writeFile(bad,'invalid');
  await assert.rejects(processAudioVolume(bad,options),/ffmpeg/);
  assert.deepEqual((await readdir(dir)).sort(),[input,result.path,bad].map(f=>basename(f)).sort());
  console.log('WAV fallback, source preservation and failed conversion cleanup passed');
} finally {
  await rm(dir,{recursive:true,force:true,maxRetries:3});
}
