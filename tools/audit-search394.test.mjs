import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createReverseImageRoutes } from '../.runtime-ts/src/reverse-image-settings.js';
import { createReverseImageSearch } from '../.runtime-ts/src/bridge/reverse-image-search.js';
import { reserveSerpUpload, serpUsage } from '../.runtime-ts/src/serpapi-quota.js';
import { searchSerpApiLens } from '../.runtime-ts/src/serpapi-lens.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const lens={engine:'lens',enabled:true,allowPublicUpload:true,prewarmEnabled:false};
const serp={...lens,serpApiFallback:true,serpApiKey:'fake-key',serpDailyLimit:2,serpMonthlyLimit:3};
const result='Google Lens\n匹配网页\nhttps://example.org/art';
async function temp(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic394-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const old=process.env.HAKIMI_SERPAPI_KEY;
  delete process.env.HAKIMI_SERPAPI_KEY;
  t.after(()=>{if(old!==undefined) process.env.HAKIMI_SERPAPI_KEY=old;else delete process.env.HAKIMI_SERPAPI_KEY;});
  return dir;
}
async function fixture(t, overrides={}) {
  const dir=await temp(t);
  const sent=[], requests=[], bot={};
  let clock=Date.now(),seq=10001;
  const ports={stateDir:dir,getCfg:()=>({}),getBot:()=>bot,getSelfUserId:()=>'88',getSocialV2:()=>({}),
    ignoredSender:()=>false,isOwnerUser:uid=>uid==='4',isSessionAllowedInCurrentMode:()=>true,isGroupMutedNow:()=>false,
    now:()=>clock,extractMediaFromSegments:ms=>ms.map(()=>({kind:'image'})),fetchOneBotImage:async()=>({buffer:png}),
    sendToQQ:async(key,text)=>sent.push([key,text]),lens:async()=>{requests.push('lens');return result;},...overrides};
  let service=createReverseImageSearch(ports);
  await service.ready;
  t.after(()=>service.close());
  const route=createReverseImageRoutes({STATE_DIR:dir,onImageSearchSettingsChanged:()=>service.refresh()});
  async function config(body,auth=true){
    let response;
    await route({method:body?'POST':'GET',headers:{}},{},{pathname:'/api/reverse-image-search/config'},{
      consoleAuthenticated:auth,readBody:async()=>body,sendJson:(data,status=200)=>{response={...data,status}}});
    return response;
  }
  const send=(text,{at=true,count=1,user='4',group='7',extra=[]}={})=>{
    const message=[{type:'text',data:{text}},...extra];
    if(at)message.push({type:'at',data:{qq:'88'}});
    for(let i=0;i<count;i++)message.push({type:'image',data:{file:'pic.png'}});
    clock+=11000;
    return service.start({kind:'group',id:group,ticket:{liveOneBot:true},prep:{key:'qq:group:'+group,isOwner:user==='4',incomingChannel:'qq'},
      event:{post_type:'message',message_type:'group',message_id:seq++,self_id:'88',user_id:user,group_id:group,message}});
  };
  return {dir,config,send,sent,requests,bot,recall:(k,ref)=>service.recall(k,ref),
    restart:async()=>{await service.close();service=createReverseImageSearch(ports);await service.ready;},
    advance:ms=>{clock+=ms;}};
}

test('#394 old settings and operator-only paid provider grants',async t=>{
  const f=await fixture(t);
  await fs.writeFile(path.join(f.dir,'reverse-image-search.json'),JSON.stringify({enabled:true,apiKey:'old',allowPublicUpload:true,other:1}));
  const initial=(await f.config()).config;
  assert.equal(initial.engine,'google_vision');
  assert.deepEqual([initial.naturalLanguageEnabled,initial.persistentCacheEnabled,initial.serpApiFallback],[false,false,false]);
  assert.equal((await f.config(serp,false)).status,403);
  for(const bad of [{...serp,visionFallback:true},{serpDailyLimit:0},{serpMonthlyLimit:100001},{serpApiKey:'bad key'},{naturalLanguageEnabled:1}]){
    assert.equal((await f.config(bad)).status,400);
  }
  const saved=await f.config(serp);
  assert.equal(saved.config.hasSerpApiKey,true);
  assert.ok(!JSON.stringify(saved).includes(serp.serpApiKey));
  assert.equal(JSON.parse(await fs.readFile(path.join(f.dir,'reverse-image-search.json'))).other,1);
  assert.equal((await f.config({clearSerpApiKey:true})).config.serpApiFallback,false);
});
test('#394 typed natural requests require explicit opt-in, direct mention and one photo',async t=>{
  const f=await fixture(t);
  const query='请帮我搜一下这张图';
  await f.config(lens);
  assert.equal(f.send(query),null);
  await f.config({naturalLanguageEnabled:true});
  for(const opts of [{at:false},{count:0},{extra:[{type:'json'}]}])assert.equal(f.send(query,opts),null);
  for(const text of ['不要帮我搜一下这张图','这是什么','转发：请帮我搜一下这张图'])assert.equal(f.send(text),null);
  await f.send(query,{count:2});
  await f.send(query,{user:'6'});
  assert.equal(f.requests.length,0);
  await f.send(query);
  assert.equal(f.requests.length,1);
});
test('#394 cache isolates senders and groups; recall of a hit survives restart',async t=>{
  const f=await fixture(t);
  await f.config({...lens,allowMembers:true,persistentCacheEnabled:true});
  await f.send('/搜图');
  await f.restart();
  await f.send('/搜图');
  assert.equal(f.requests.length,1);
  await f.recall('qq:group:7',10002);
  await f.restart();
  await f.send('/搜图');
  await f.send('/搜图',{user:'6'});
  await f.send('/搜图',{group:'8'});
  assert.equal(f.requests.length,4);
  await f.config({persistentCacheEnabled:false});
  await f.config({persistentCacheEnabled:true});
  await f.restart();
  await f.send('/搜图');
  assert.equal(f.requests.length,5);
  f.advance(3*86400000+1);
  await f.send('/搜图');
  assert.equal(f.requests.length,6);
});
test('#394 quota across concurrent requests, restart, day/month rollover, clock rollback and corruption',async t=>{
  const dir=await temp(t),now=new Date(2026,5,20,12).getTime();
  const claims=await Promise.all(Array.from({length:5},()=>reserveSerpUpload(dir,serp,now)));
  assert.equal(claims.filter(Boolean).length,2);
  assert.equal((await serpUsage(dir,now)).serpDailyUsed,2);
  assert.equal(await reserveSerpUpload(dir,serp,now+86400000),true);
  assert.equal(await reserveSerpUpload(dir,serp,now),false);
  assert.equal(await reserveSerpUpload(dir,serp,now+86400000),false);
  assert.equal(await reserveSerpUpload(dir,serp,now+31*86400000),true);
  const file=path.join(dir,'reverse-image-serp-usage.json');
  await fs.writeFile(file,'{broken');
  assert.equal(await reserveSerpUpload(dir,serp,now),false);
  assert.equal(await fs.readFile(file,'utf8'),'{broken');
});
test('#394 SerpApi reserve before upload, no secret echo or replay',async()=>{
  const events=[];
  const imageId='temp-id';
  const call={buffer:png,apiKey:'fake-key',reserve:async()=>{events.push('reserve');return true;},
    fetchImpl:async(url,init)=>{
      events.push(init.method);
      assert.equal(init.redirect,'error');
      if(init.method==='POST')return Response.json({image_id:imageId});
      return Response.json({visual_matches:[{link:'https://example.org/'+imageId},{link:'https://example.org/art',title:'fake-key'}]});
    }};
  const answer=await searchSerpApiLens(call);
  assert.deepEqual(events,['reserve','POST','GET']);
  assert.match(answer,/example.org\/art/);
  assert.doesNotMatch(answer,/temp-id|fake-key/);
  await assert.rejects(searchSerpApiLens({...call,reserve:async()=>false}),/额度/);
  assert.equal(events.length,3);
});
test('#394 Lens fallback only when allowed and not generic; never send stale results',async t=>{
  let uploads=0;
  const f=await fixture(t,{lens:async()=>null,serp:async opts=>{
    assert.ok(await opts.reserve());
    uploads++;return result;
  }});
  await f.config(serp);
  await f.send('/搜图 通用');
  assert.equal(uploads,0);
  await f.send('/搜图');
  assert.equal(uploads,1);
  await f.send('/搜图');
  assert.equal(uploads,1);
  assert.equal((await f.config()).config.serpDailyUsed,1);
});

test('#394 recall of a same-process hit evicts both caches; disk contains only sanitized, scoped results',async t=>{
  let link=result;
  const f=await fixture(t,{lens:async()=>{f.requests.push(true);return link;}});
  await f.config({...serp,persistentCacheEnabled:true});
  const cache=path.join(f.dir,'reverse-image-search-cache.json');
  await f.send('/搜图');
  await f.send('/搜图');
  assert.equal(f.requests.length,1);
  const data=await fs.readFile(cache,'utf8');
  assert.doesNotMatch(data,/fake-key|qq:group|pic\.png|iVBOR/);
  const row=JSON.parse(data).rows[0];
  assert.equal(row.refs.length,2);
  for(const ref of row.refs)assert.match(ref,/^[a-f0-9]{64}$/);
  await f.recall('qq:group:7',10002);
  link='https://example.org/image?token=secret';
  await f.send('/搜图');
  assert.equal(f.requests.length,2);
  await assert.rejects(fs.stat(cache),{code:'ENOENT'});
  await f.restart();
  await f.send('/搜图');
  assert.equal(f.requests.length,3);
});
test('#394 revoke while waiting for Lens or during Serp lookup blocks late uploads and sends',async t=>{
  const context=await fixture(t,{lens:async()=>{
    await context.config({clearSerpApiKey:true});
    return null;
  },serp:async()=>{context.requests.push(true);return result;}});
  await context.config(serp);
  await context.send('/搜图');
  assert.deepEqual([context.requests,context.sent],[[],[]]);
  const after=await fixture(t,{lens:async()=>null,serp:async opts=>{
    after.requests.push(await opts.reserve());
    await after.config({clearSerpApiKey:true});
    return result;
  }});
  await after.config(serp);
  await after.send('/搜图');
  assert.deepEqual(after.requests,[true]);
  assert.equal(after.sent.length,0);
  assert.equal((await after.config()).config.serpDailyUsed,1);
});
test('#394 SerpApi does not forward image ID, query secrets or error details after abort',async ()=>{
  let live=true;
  const init={buffer:png,apiKey:'fake-key',reserve:async()=>true,current:()=>live};
  const events=[];
  const result=await searchSerpApiLens({...init,fetchImpl:async(url,opts)=>{
    events.push(opts.method);
    live=false;
    return Response.json({image_id:'stop'});
  }});
  assert.equal(result,null);
  assert.deepEqual(events,['POST']);
  live=true;
  await assert.rejects(searchSerpApiLens({...init,fetchImpl:async(url,opts)=>{
    if(opts.method==='POST')return Response.json({image_id:'private-id'});
    throw Error(url);
  }}),err=>/SerpApi 搜图失败/.test(err.message)&&!/private-id|fake-key/.test(err.message));
});

test('#394 overlapping legacy and new settings preserve both patches and revoke before later reads',async t=>{
  const f=await fixture(t);
  await f.config(serp);
  const [legacy,extensions,cleared]=await Promise.all([
    f.config({maxResultsPerEngine:4}),
    f.config({naturalLanguageEnabled:true,serpDailyLimit:5}),
    f.config({clearSerpApiKey:true})
  ]);
  const read=await f.config();
  for(const response of [legacy,extensions,cleared,read])assert.equal(response.status,200);
  const saved=read.config;
  assert.deepEqual([saved.maxResultsPerEngine,saved.naturalLanguageEnabled,saved.serpDailyLimit,saved.serpKeySource,saved.serpApiFallback],
    [4,true,5,'none',false]);
  process.env.HAKIMI_SERPAPI_KEY='synthetic-env';
  assert.equal((await f.config({serpApiFallback:true})).config.serpKeySource,'env');
  const revoked=await f.config({clearSerpApiKey:true});
  assert.equal(revoked.config.serpApiFallback,false);
  assert.equal(revoked.config.serpKeySource,'env');
  assert.ok(!JSON.stringify(revoked).includes('synthetic-env'));
});
