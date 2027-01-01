import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm,readdir,utimes,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {GeneratedImageArchive,imageArchive,mediaSettings,stickerQuality} from '../.runtime-ts/src/generated-image-archive.js';
import {createGroupMemberAndReplyResolver} from '../.runtime-ts/src/bridge/group-member-reply-resolver.js';
import {createMediaPipeline} from '../.runtime-ts/src/bridge/media-pipeline.js';
import {createGeneratedSender} from '../.runtime-ts/src/bridge/v5-media-images.js';
import {createRecall} from '../.runtime-ts/src/bridge/v5-mux-pending.js';
import {handleSocialSettings} from '../.runtime-ts/src/v5/social-settings.js';

const key='qq:private:22',id='-7812';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
async function fixture(t,enabled=true){
 const root=await mkdtemp(join(tmpdir(),'archive396-'));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 const prefs={enabled},cfg={socialV2:{media:{generatedImageArchive:prefs}}},store=new Map();
 const state={account:'33',warnings:0};
 const start=()=>{
   const archive=new GeneratedImageArchive(cfg,root,()=>state.account,()=>state.warnings++);
   const close=archive.start(store);
   t.after(close);
   return {archive,close};
 };
 return {root,cfg,store,state,prefs,start,...start(),dir:join(root,'generated-image-archive')};
}
function resolver(archive,read) {
 const bot={getMessage:read};
 return createGroupMemberAndReplyResolver({archive,getBotForKey:()=>bot,segmentsToText:async()=> 'text',
  extractMediaFromSegments:()=>[{kind:'image',file:'remote'}],rememberSeenForwardIds(){}});
}
test('396 private self message requires recipient proof, with cold and warm cache',async()=>{
 let peer=22;
 const r=resolver(undefined,async()=>({user_id:33,sender:{user_id:33},target_id:peer,message_id:id}));
 const lookup=(target,self)=>r.resolveReplyInfo('private',target,id,self,'qq');
 assert.ok(await lookup(22,33));
 assert.equal(await lookup(22,null),null);
 assert.equal(await lookup(22,34),null);
 assert.equal(await lookup(23,33),null);
 assert.ok(await lookup(22,33));
 peer=undefined;
 const cold=resolver(undefined,async()=>({user_id:33,message_id:id}));
 assert.equal(await cold.resolveReplyInfo('private',22,id,33,'qq'),null);
});
test('396 remote replies reject recalls, conflicting senders, groups and mismatched message IDs',async()=>{
 for(const bad of [{recalled:true},{sender:{user_id:34}},{group_id:5},{message_id:14}]){
   const r=resolver(undefined,async()=>({user_id:22,...bad}));
   for(let i=0;i<2;i++)assert.equal(await r.resolveReplyInfo('private',22,id,null,'qq'),null);
 }
});
test('396 opt in required, TTL and max bytes enforced on each read and cleanup',async t=>{
 const f=await fixture(t,undefined);
 delete f.prefs.enabled;
 await f.archive.record(key,id,image);
 assert.deepEqual(await readdir(f.root),[]);
 f.prefs.enabled=true;
 await f.archive.record(key,id,image);
 const [{file}]=await f.archive.lookup(key,id);
 assert.equal(await f.archive.read(key,file,image.length-1),null);
 f.prefs.enabled=false;
 assert.equal(await f.archive.read(key,file,image.length),null);
 f.prefs.enabled=true;
 const [stored]=await readdir(f.dir);
 const old=Date.now()/1000-31*86400;
 await utimes(join(f.dir,stored),old,old);
 assert.equal(await f.archive.read(key,file,image.length),null);
 assert.deepEqual(await f.archive.lookup(key,id),[]);
 await writeFile(join(f.dir,'untouched.png'),image);
 assert.equal((await f.archive.prune()).removed,1);
 assert.deepEqual(await readdir(f.dir),['untouched.png']);
});
test('396 successful generated sender persists, quotes after restart; other accounts and sessions cannot read',async t=>{
 const f=await fixture(t);
 const path=join(f.root,'cat-workspace','image.png');
 await mkdir(join(f.root,'cat-workspace'));
 await writeFile(path,image);
 let fail=true;
 const send=createGeneratedSender({ROOT:f.root,cfg:f.cfg,MAX_MEDIA_BYTES:1e6,canonicalV2Key:k=>k,
   sendChainFor:()=>Promise.resolve(),rememberSendChain(){},captureSendGuard:()=>()=>{},randInt:()=>0},
 {rememberSelfSentMessageId(){},resolveTurnAwareMediaDelayMs:()=>0},
 {checkImageBudget(){},sendImageOnChain:async()=>{if(fail)throw Error('transport');return {message_id:id}}});
 await assert.rejects(send(key,path),/transport/);
 assert.deepEqual(await f.archive.lookup(key,id),[]);
 fail=false;
 assert.equal((await send(key,path)).messageId,id);
 await f.close();
 assert.equal(imageArchive(f.cfg),undefined);
 const {archive}=f.start();
 let calls=0;
 const r=resolver(archive,async()=>{calls++;return null});
 const ref=await r.resolveReplyInfo('private',22,id,null,'qq');
 assert.equal(calls,0);
 assert.equal(ref.userId,'33');
 const pipe=createMediaPipeline({getCfg:()=>f.cfg,getMessageMediaStore:()=>f.store});
 const fetch=k=>pipe.fetchOneBotImage(ref.media[0],{sessionKey:k});
 assert.deepEqual((await fetch('private:22')).buffer,image);
 for(const other of ['qq:private:23','qq:group:22','wechat:private:22','']){
  assert.equal(await fetch(other),null);
  assert.deepEqual(await archive.lookup(other,id),[]);
 }
 f.state.account='44';
 assert.equal(await fetch(key),null);
 f.state.account='33';
 const recall=createRecall({convKey:()=>key,canonicalV2Key:k=>k,getSocialV2:()=>({conversations:new Map()}),messageMediaStore:f.store});
 recall.handleRecallNotice({notice_type:'friend_recall',user_id:22,message_id:id});
 assert.equal(await fetch(key),null);
 assert.equal(await r.resolveReplyInfo('private',22,id,null,'qq'),null);
});
test('396 archive storage failures do not overwrite or expose unrelated files',async t=>{
 const f=await fixture(t);
 await writeFile(f.dir,image);
 await f.archive.record(key,id,image);
 assert.ok(f.state.warnings>0);
 assert.deepEqual(await readFile(f.dir),image);
 await rm(f.dir);
 await f.archive.record(key,id,image);
 const [name]=await readdir(f.dir);
 await link(join(f.dir,name),join(f.root,'alias'));
 assert.deepEqual(await f.archive.lookup(key,id),[]);
});
test('396 concurrent recall during publish cannot leave a readable reference',async t=>{
 const f=await fixture(t);
 await Promise.all([f.archive.record(key,id,image),f.archive.recall(key,id)]);
 assert.deepEqual(await f.archive.lookup(key,id),[]);
 assert.deepEqual(await readdir(f.dir),[]);
});
test('396 admin only archive controls',async t=>{
 const f=await fixture(t);
 await f.archive.record(key,id,image);
 for(const [method,action] of [['GET','status'],['POST','prune']]){
   for(const headers of [{'x-agent-token':'abc'},{'x-agent-call':''},{}]){
    let status,body;
    await handleSocialSettings({cfg:f.cfg},{headers,method},new URL('http://localhost/api/socialV2/generated-image-archive/'+action),
     {sendJson:(r,s=200)=>{body=r;status=s}});
    if(Object.keys(headers).length)assert.equal(status,403);
    else {assert.equal(status,200);assert.equal((body.stats||body).count,1)}
   }
 }
});
test('396 bounded settings and lossless non-integer MiB patches',async()=>{
 const bytes=2222222;
 const prior={maxBytes:bytes,extra:'legacy',generatedImageArchive:{enabled:false,retentionDays:91,other:'keep'}};
 const quality=mediaSettings(prior,{maxLongEdge:8192});
 assert.deepEqual(quality,{...prior,maxLongEdge:2048});
 const saved=mediaSettings(quality,{generatedImageArchive:{enabled:true}});
 assert.deepEqual(saved,{...quality,generatedImageArchive:{...prior.generatedImageArchive,enabled:true}});
 assert.deepEqual(stickerQuality({maxBytes:bytes},{gifMaxEdge:5000}),{maxBytes:bytes,gifMaxEdge:3840});
 assert.equal(stickerQuality({maxBytes:bytes},{gifMaxBytes:0}).gifMaxBytes,bytes);
 let file={socialV2:{media:prior,sticker:{collect:{maxBytes:bytes,shareAcrossGroups:false}}}};
 const cfg=structuredClone(file);
 const ctx={cfg,ROOT:'.',readConfigObject:()=>structuredClone(file),atomicWriteJson:(_,v)=>{file=v},log(){}};
 for(const patch of [{media:{maxLongEdge:2048}},{media:{generatedImageArchive:{enabled:true}}},{sticker:{collect:{gifMaxEdge:960}}}]){
  let reply;
  await handleSocialSettings(ctx,{method:'POST',headers:{}},new URL('http://localhost/api/socialV2/config'),
    {readBody:async()=>patch,sendJson:r=>{reply=r}});
  assert.ok(reply.ok);
 }
 assert.deepEqual(file.socialV2.media,saved);
 assert.deepEqual(file.socialV2.sticker.collect,{maxBytes:bytes,shareAcrossGroups:false,gifMaxEdge:960});
});
