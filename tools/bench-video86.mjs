// Local synthetic long video + real DASH mux. No CDN, credentials or user files.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {promisify} from 'node:util';
import {createNativeDownloader,nativeVideoBudget} from '../.runtime-ts/src/v5/bili-download.js';
import {publicPlayback} from '../.runtime-ts/src/v5/public-video-fallback.js';
const run=promisify(execFile);
const root=await fs.mkdtemp(path.join(os.tmpdir(),'cat-video86-'));
const bin=process.env.FFMPEG_PATH||'ffmpeg';
const probe=process.env.FFPROBE_PATH||'ffprobe';
const encode=args=>run(bin,['-nostdin','-hide_banner','-loglevel','error',...args],{cwd:root,timeout:90000,windowsHide:true});
const sample=async file=>fs.readFile(path.join(root,file));
async function exerciseDash(){
 await encode(['-f','lavfi','-i','testsrc2=size=128x72:rate=8','-t','2','-c:v','libx264','video.mp4']);
 await encode(['-f','lavfi','-i','anullsrc=r=24000:cl=mono','-t','2','-c:a','aac','audio.m4a']);
 const urls=[];
 const buffer=await publicPlayback(async()=>({dash:{video:[{baseUrl:'https://cdn.invalid/video.mp4'}],audio:[{base_url:'https://cdn.invalid/audio.m4a'}]}}),
   root,4194304,{lookupFn:async()=>[{address:'93.184.216.34'}],fetchFn:async url=>{
     const file=new URL(url).pathname.slice(1);urls.push(file);
     return {statusCode:200,buffer:await sample(file)};
   },ffmpegPath:bin});
 assert.deepEqual(urls,['video.mp4','audio.m4a']);
 assert.ok(buffer);await fs.writeFile(path.join(root,'muxed.mp4'),buffer);
 const {stdout}=await run(probe,['-v','error','-show_entries','stream=codec_type','-of','json','muxed.mp4'],{cwd:root});
 assert.deepEqual(JSON.parse(stdout).streams.map(s=>s.codec_type),['video','audio']);
 console.log('Public DASH: 2 requests, video+audio, bytes',buffer.length);
}
async function longSample(){
 await encode(['-f','lavfi','-i','testsrc2=size=160x90:rate=4','-f','lavfi','-i','anullsrc=r=24000:cl=mono',
  '-t','1810','-c:v','libx264','-preset','veryfast','-b:v','100k','-c:a','aac','-b:a','24k','source.mp4']);
 const source=await sample('source.mp4');
 let reads=0;
 const download=createNativeDownloader({mediaCacheDir:()=>root,resolveLiveFfmpeg:()=>bin,
   requestPlayUrl:async()=>({code:0,data:{durl:[{url:'https://cdn.invalid/sample',size:source.length}]}}),
   fetchSafeBiliBytes:async()=>{reads++;return {buffer:source}}});
 const t0=performance.now();
 const out=await download({durationSec:1810,isOwner:true,cacheKey:'test:p1'});
 const elapsedMs=performance.now()-t0;
 assert.equal(out.ok,true,out.reason);assert.equal(reads,1);
 assert.ok(out.bytes<14*1024*1024);assert.equal(out.clipMode,'head-tail-15m');
 const {stdout}=await run(probe,['-v','error','-select_streams','v:0','-show_entries','packet=pts_time,size','-of','json',out.filePath],{maxBuffer:4*1024*1024});
 const packets=JSON.parse(stdout).packets;
 const counts=new Map();
 for(const pkt of packets){
   const t=Math.floor(Number(pkt.pts_time));
   counts.set(t,(counts.get(t)||0)+Number(pkt.size)*8/1000);
 }
 assert.ok(counts.size>=1799);
 console.log(JSON.stringify({rawBytes:source.length,reads,elapsedMs,outputBytes:out.bytes,videoPeakKbps:Math.max(...counts.values()),vbv:nativeVideoBudget(1800,'24k'),seconds:counts.size}));
 const cancel=new AbortController();
 const pending=download({durationSec:1810,isOwner:true,cacheKey:'cancel:p1',signal:cancel.signal});
 const timer=setTimeout(()=>cancel.abort(),300);
 await assert.rejects(pending,{name:'AbortError'});clearTimeout(timer);
 assert.equal((await fs.readdir(root)).filter(n=>n.startsWith('bili_')).length,1);
 console.log('Cancelled encoding: no additional video cached');
}
try{await exerciseDash();await longSample()}
finally{await fs.rm(root,{recursive:true,force:true,maxRetries:4})}
