import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { feedImages, parseQzoneFriendFeedsPayload, isAllowedQzoneImagePath } from '../.runtime-ts/src/v5/qzone-content.js';
import { createFeedReader } from '../.runtime-ts/src/v5/qzone-feed-reader.js';

test('#353 placeholder-only pictures cannot create an empty feed or inflate picture counts',()=>{
  const stub='https://qzonestyle.gtimg.cn/qzone_v7/img/loading.gif';
  const real='https://a1.qpic.cn/psc?/demo/photo/c';
  const feeds=parseQzoneFriendFeedsPayload({feeds:[
    {uin:'20001',tid:'skip',pics:[stub]},
    {uin:'20002',tid:'keep',pics:[{url:stub},{url2:stub,url3:real}]},
    {uin:'20003',tid:'fallback',pics:[stub],html:'<img src="'+stub+'"><img src="'+real+'">'},
  ]});
  assert.deepEqual(feeds.map(f=>[f.tid,f.imageCount,f.imageUrls]),[['keep',1,[real]],['fallback',1,[real]]]);
  assert.equal(feedImages({pics:[{},stub]}).imageCount,1);
  assert.equal(feedImages({pics:[...Array(11).fill(real),stub]}).imageCount,11);
});

test('#353 comment API distinguishes expired business replies, malformed payloads and HTTP errors',async()=>{
  let expired=0;
  let body='{"code":0,"subcode":-3000}',status=200;
  const reader=createFeedReader({getConfig:()=>({enabled:true}),normalizeQzoneConfig:x=>x,
    resolveCredentials:async()=>({ok:true,uin:'12345'}),buildQzoneHeaders:()=>({}),
    invalidateCookieCache:()=>expired++,fetchImpl:async()=>new Response(body,{status})});
  const call=()=>reader.listFeedComments({tid:'abcd'});
  const res=await call();
  assert.equal(res.statusCode,400);
  assert.equal(res.reason,'cookie_expired');
  body='invalid';
  assert.equal((await call()).statusCode,502);
  status=503;
  assert.equal((await call()).statusCode,503);
  assert.equal(expired,1);
});

test('a valid synthetic asset remains available to Qzone after filtering feed images',t=>{
  const rootDir=mkdtempSync(join(tmpdir(),'feed110-'));
  t.after(()=>rmSync(rootDir,{recursive:true,force:true}));
  mkdirSync(join(rootDir,'assets'));
  const asset=join(rootDir,'assets','test.png');
  writeFileSync(asset,'synthetic');
  assert.equal(isAllowedQzoneImagePath(asset,{rootDir}),true);
});
