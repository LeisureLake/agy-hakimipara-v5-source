import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { normalizeImageForModel, sniffImage } from '../.runtime-ts/src/media-normalize.js';
import { createImageCache } from '../.runtime-ts/src/bridge/v5-snapshot-images.js';
import { createMediaPipeline } from '../.runtime-ts/src/bridge/media-pipeline.js';

const ffmpeg = (...args) => promisify(execFile)('ffmpeg', ['-nostdin','-hide_banner', ...args], { windowsHide: true });
const gif = async (dir, frames) => {
  const file = path.join(dir, 'sample.gif');
  await ffmpeg('-v','error','-f','lavfi','-i','testsrc2=size=112x82:rate=10','-frames:v',String(frames),file);
  return readFile(file);
};
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'animation111-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  return dir;
}
test('377 CLI snapshot shares a silent H.264 clip without losing metadata or crossing backend capabilities', async t => {
  const dir = await fixture(t);
  const data = (await gif(dir,40)).toString('base64');
  const media = [{kind:'image',file:'fixture.gif'}];
  const key='qq:group:1', snapshot={messages:[{messageId:42}]};
  let calls = 0, cli = true;
  const { fetchMediaData } = createMediaPipeline({
    rootDir:dir, getCfg:()=>({}), getBot:()=>({getImage:async()=>{calls++;return {base64:data};}}),
  });
  const cache = createImageCache({ STATE_DIR:dir, fetchMediaData, findMessageMedia:()=>media, preferAnimatedVideo:()=>cli });
  const warm=cache.warmIncomingMediaForWake(key,42,media);
  await warm.done;
  const [video] = await cache.preCacheWakeSnapshotImages(key,snapshot);
  assert.equal(calls,1);
  assert.deepEqual(video,warm.ready[0]);
  assert.equal(video.mediaType,'animated_gif_video');
  assert.equal(video.recommendedFps,1.5);
  assert.match(video.filePath,/\.mp4$/);
  const { stderr }=await ffmpeg('-i',video.filePath,'-f','null','-');
  assert.match(stderr,/Video: h264/);
  assert.doesNotMatch(stderr,/Audio:/);
  cli=false;
  const [sheet]=await cache.preCacheWakeSnapshotImages(key,snapshot);
  assert.equal(calls,2);
  assert.match(sheet.filePath,/\.jpg$/);
  assert.equal(sheet.mediaType,'animated_gif_sheet');
  assert.match(sheet.note,/单张动图/);
  assert.match(sheet.note,/拼图/);
  const [inline]=await fetchMediaData(media,{sessionKey:key});
  assert.equal(inline.mimeType,'image/jpeg');
  assert.match(inline.text,/单张动图/);
  assert.equal((await readdir(dir)).some(name=>name.startsWith('qqb-media-')),false);
});
test('377 very short animations stay on the image channel and static images are unchanged', async t => {
  const dir=await fixture(t);
  const short=await normalizeImageForModel(await gif(dir,3),'image/gif',{preferAnimatedVideo:true,tmpDir:dir});
  assert.equal(short.mimeType,'image/jpeg');
  assert.equal(short.isContactSheet,true);
  const still=await normalizeImageForModel(short.buffer,short.mimeType,{preferAnimatedVideo:true,tmpDir:dir});
  assert.equal(still.mimeType,'image/jpeg');
  assert.equal(still.mediaType,undefined);
  assert.equal(still.note,'');
});
test('377 WebP frame timing comes from bounded ANMF headers, not a guessed frame count',()=>{
  const blob=Buffer.alloc(30+2*24);
  blob.write('RIFF');blob.writeUInt32LE(blob.length-8,4);blob.write('WEBPVP8X',8);blob.writeUInt32LE(10,16);
  blob[20]=2;
  for(const [off,duration] of [[30,500],[54,1000]]){
    blob.write('ANMF',off);blob.writeUInt32LE(16,off+4);blob.writeUIntLE(duration,off+20,3);
  }
  assert.equal(sniffImage(blob).durationMs,1500);
  assert.doesNotThrow(()=>sniffImage(blob.subarray(0,75)));
});
