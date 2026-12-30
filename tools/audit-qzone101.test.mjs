import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createQzonePosting} from '../.runtime-ts/src/bridge/v5-companion-qzone.js';
import {createQzoneClient} from '../.runtime-ts/src/qzone-client.js';
import {recentPosts} from '../.runtime-ts/src/v5/qzone-media.js';

async function directory(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qzone101-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}
const text='春风吹过河岸，今天看见一只很可爱的小鸟';
function scheduler(dir,id,content,send) {
  const qzone={enabled:true,cookieMode:'webhook',webhookUrl:'https://synthetic.invalid/post',
    postSchedule:false, postImageMode:'none', minPostIntervalMin:0};
  const env={ROOT:dir,STATE_DIR:dir,getCfg:()=>({qzone}),getSocialV2:()=>({}),getSelfDisplayName:()=> '合成',
    readRoleState:()=>({}),getSemanticAux:()=>({chatJson:async()=>({content})}),log(){}};
  const client=createQzoneClient({stateDir:dir,getConfig:()=>qzone,getSelfUserId:()=>id,fetchImpl:send});
  return createQzonePosting(env,client,{},{}).runAutonomousQzonePost({force:true});
}
test('#336 restart and similar text, account separation and parallel scheduler instances',async t=>{
  const dir=await directory(t);
  let sent=0;
  const send=async()=>{sent++;return Response.json({ok:true});};
  await Promise.all([scheduler(dir,'111111',text,send), scheduler(dir,'111111',text,send)]);
  assert.equal(sent,1);
  assert.equal((await scheduler(dir,'111111',text+'呀！',send)).skipped,true);
  assert.equal((await scheduler(dir,'222222',text,send)).ok,true);
  assert.equal(sent,2);
  const files=(await fs.readdir(dir)).filter(f=>f.startsWith('qzone-auto-'));
  assert.equal(files.length,2);
  for (const file of files) {
    const body=await fs.readFile(path.join(dir,file),'utf8');
    assert.deepEqual(Object.keys(JSON.parse(body)[0]),['at','marks']);
    assert.doesNotMatch(body,/春风|synthetic/);
  }
});
test('#336 explicit refusal retries and uncertain webhook replies stay reserved',async t=>{
  const dir=await directory(t);
  let attempts=0;
  const send=async()=>Response.json({ok:++attempts>1});
  assert.equal((await scheduler(dir,'333333',text,send)).ok,false);
  assert.equal((await scheduler(dir,'333333',text,send)).ok,true);
  assert.equal(attempts,2);
  for (const [id,unknown] of [['444444',async()=>new Response('')],['555555',async()=>Response.json({ok:false},{status:502})],
    ['666666',async()=>{throw Error('timeout');}]]) {
    await assert.rejects(scheduler(dir,id,text,unknown));
    assert.equal((await scheduler(dir,id,text,send)).skipped,true);
  }
  assert.equal(attempts,2);
});
test('#336 expiry, bounded history and corrupt journal preservation',async t=>{
  const dir=await directory(t);
  const start=Date.now(), ok=async()=>({ok:true});
  const post=(value,at=start)=>recentPosts(dir).post('777777',value,ok,at);
  await post(text);
  const file=path.join(dir,(await fs.readdir(dir))[0]);
  assert.equal((await post(text,start+7*86400_000)).ok,true);
  for(const c of '甲乙丙丁戊己')assert.equal((await post(c.repeat(10),start+7*86400_000)).ok,true);
  assert.equal(JSON.parse(await fs.readFile(file,'utf8')).length,5);
  await fs.writeFile(file,'[]');
  assert.equal((await post(text)).ok,true);
  for (const bad of ['{','[null]','{"marks":[]}']) {
    await fs.writeFile(file,bad);
    await assert.rejects(post(text));
    assert.equal(await fs.readFile(file,'utf8'),bad);
  }
});
test('#336 account changes cancel before delivery and native receipts distinguish ambiguity from refusal',async t=>{
  const dir=await directory(t);
  const replies=[new Response(''),Response.json({code:0},{status:503}),Response.json({code:-3000}),Response.json({code:0,tid:'synthetic'})];
  const client=createQzoneClient({stateDir:dir,getConfig:()=>({enabled:true,cookieMode:'manual',
    manualCookie:'uin=o777777; skey=synthetic-offline-only'}),fetchImpl:async()=>replies.shift()});
  const post=account=>client.publishEmotion({content:text,isAutonomous:true,markAutoDate:true},Date.now(),account);
  assert.equal((await post('888888')).reason,'account_changed');
  assert.equal(replies.length,4);
  for(let i=0;i<2;i++) assert.equal((await post('777777')).uncertain,true);
  assert.equal((await post('777777')).reason,'cookie_expired');
  assert.equal((await post('777777')).ok,true);
  assert.equal(replies.length,0);
});
