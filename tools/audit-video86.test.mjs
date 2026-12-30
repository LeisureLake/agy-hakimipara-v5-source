import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {extractPublicVideo} from '../.runtime-ts/src/v5/public-video-engine.js';
import {createVideoReader} from '../.runtime-ts/src/v5/bili-video-reader.js';
import {nativeVideoBudget} from '../.runtime-ts/src/v5/bili-download.js';
const id='BV1xx411c7mD';
const link='https://www.bilibili.com/video/'+id;
const main='https://media.invalid/primary';
const backup='https://media.invalid/backup';
const sample=Buffer.concat([Buffer.from('0000ftypisom0000'),Buffer.alloc(524288,1)]);
const broken=sample.subarray(0,524288);
const json=data=>({statusCode:200,body:JSON.stringify({code:0,data})});
async function sandbox(t){
 const dir=await mkdtemp(path.join(os.tmpdir(),'video86-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}
async function mockPlayback(t,playback,download){
 const stateDir=await sandbox(t);
 const requests=[];
 const fetchFn=async url=>{
   requests.push(url);
   if(url.includes('/web-interface/view'))return json({cid:13,title:'Fixture',duration:45});
   if(url.includes('/player/playurl'))return json(playback(url));
   return download(url);
 };
 const run=opts=>extractPublicVideo(link,{stateDir,lookupFn:async()=>[{address:'93.184.216.34'}],fetchFn,...opts});
 const cache=()=>readdir(path.join(stateDir,'media-cache','extracted-videos'));
 return {run,requests,cache};
}
test('#346 Bili stream interrupted at 512 KiB switches to a mirror before caching',async t=>{
 const x=await mockPlayback(t,()=>({durl:[{url:main,backup_url:[backup],size:sample.length}]}),
   url=>({statusCode:200,buffer:url===main?broken:sample}));
 const out=await x.run();assert.equal(out.platform,'bilibili');
 assert.deepEqual(x.requests.slice(2),[main,backup]);assert.deepEqual(await readFile(out.filePath),sample);
 assert.equal((await x.run()).cached,true);assert.equal(x.requests.length,4);
});
test('#346 missing mirror requests fresh metadata, without redownloading the broken URL',async t=>{
 const x=await mockPlayback(t,url=>({durl:[{url:url.includes('qn=16')?backup:main}]}),
   url=>({statusCode:200,headers:{'content-length':String(sample.length)},buffer:url===main?broken:sample}));
 assert.equal((await x.run()).sizeBytes,sample.length);
 assert.equal(x.requests.filter(u=>u===main).length,1);assert.equal(x.requests.length,5);
});
test('#346 bounded retries, cancellation and restricted videos cannot populate cache',async t=>{
 const failed=await mockPlayback(t,()=>({durl:[{url:main}]}),()=>({statusCode:206,buffer:broken}));
 await assert.rejects(failed.run());assert.equal(failed.requests.length,5);assert.deepEqual(await failed.cache(),[]);
 const blocked=await mockPlayback(t,()=>({is_drm:true,durl:[{url:main}]}),()=>assert.fail('restricted'));
 await assert.rejects(blocked.run());assert.equal(blocked.requests.length,2);
 const controller=new AbortController();
 const canceled=await mockPlayback(t,()=>({durl:[{url:main,backup_url:[backup]}]}),()=>{
   controller.abort();return {statusCode:200,buffer:sample};
 });
 await assert.rejects(canceled.run({signal:controller.signal}),{name:'AbortError'});
 assert.equal(canceled.requests.length,3);assert.deepEqual(await canceled.cache(),[]);
});
test('#355 VBV reserves container and audio budget, both owner and group',()=>{
 for(const [duration,audio] of [[1800,24],[600,48],[1200,40]]){
   const [max,rate,buf,burst]=nativeVideoBudget(duration,audio+'k');
   assert.equal(max,'-maxrate');assert.equal(buf,'-bufsize');
   const kbps=parseInt(rate,10);assert.equal(parseInt(burst,10),kbps*2);
   assert.ok((kbps+audio)*duration*1000/8<14*1024*1024);
 }
});
test('#355 aborted or partial video never records a watch, subsequent success records once',async t=>{
 const dir=await sandbox(t);
 const cache={entries:{}};
 let saved=0;
 let mode='abort';
 const controller=new AbortController();
 const read=createVideoReader({resolveShortUrlIfNeeded:async x=>x,loadStoredCred:()=>null,getNav:async()=>null,now:Date.now,
   apiGetJson:async()=>({code:0,data:{aid:1,cid:2,bvid:id,duration:45,title:'fixture'}}),
   mediaCacheDir:()=>dir,loadAndPruneVideoCache:()=>cache,saveVideoCache:()=>{saved++},resolveLiveFfmpeg:()=>'',
   requestPlayUrl:async()=>({code:0,data:{durl:[{url:main,size:sample.length}]}}),
   buildVideoVisual:async()=>null, fetchSafeBiliBytes:async()=>{
     if(mode==='abort')controller.abort();
     return {buffer:mode==='partial'?broken:sample};
   }});
 const opts={visual:'native',includeComments:false,includeSubtitles:false};
 await assert.rejects(read(link,{...opts,signal:controller.signal}),{name:'AbortError'});
 mode='partial';assert.equal((await read(link,opts)).video.ok,false);
 assert.equal(saved,0);assert.deepEqual(await readdir(dir),[]);
 mode='ok';assert.equal((await read(link,opts)).video.ok,true);
 assert.equal(saved,1);assert.equal(Object.values(cache.entries)[0].watchCount,1);
});
