import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDouyinSources } from '../.runtime-ts/src/bridge/v5-companion-sources.js';
import { createDouyinRoutes } from '../.runtime-ts/src/routes/douyin.js';
import { startQzoneScheduler } from '../.runtime-ts/src/bridge/v5-companion-qzone.js';
import { activateBridgeMode, stopBridgeMode } from '../.runtime-ts/src/v5/lite-runtime-mode.js';

const message = { recipientName:'Alex', latestMessage:'fixture', fingerprint:'f', conversationId:'fixture-room' };
async function fixture(t, enabled=true){
  const dir=await mkdtemp(join(tmpdir(),'social123-'));
  const old=JSON.stringify({ledger:{dateStr:'2000-01-01'},imMouseDownFixMigrated:true,friendBindings:{},repliedFingerprints:[]});
  await writeFile(join(dir,'douyin-state.json'),old);
  const cfg={douyin:{enabled,allowAutoReply:true,allowedFriends:['Alex']}};
  const calls=[];
  const aux={chatJson:async()=>({reply:'synthetic'})};
  const social={paused:false};
  const ports={STATE_DIR:dir, getCfg:()=>cfg, getSocialV2:()=>social, getSemanticAux:()=>aux,
    readRoleState:()=>({role:'fixture'}), currentRoleHintV2:()=>'role',hasKnownTokenFragment:()=>false,
    log:()=>{},appendActivity:()=>{}};
  const {douyinCdp:cdp,douyinWatch:watch}=createDouyinSources(ports,cfg,{});
  t.after(async()=>{watch.stopChatPoller();await rm(dir,{recursive:true,force:true,maxRetries:4});});
  cdp.readUnreadDirectMessages=async()=>({items:[{...message}]});
  watch.replyDirectMessage=async input=>{calls.push(input);return {ok:true};};
  return {watch,cdp,aux,calls,cfg,social,old,file:join(dir,'douyin-state.json')};
}

test('disabled Douyin startup does not rewrite the legacy daily ledger',async t=>{
  const {watch,file,old}=await fixture(t,false);
  assert.equal(watch.syncChatPoller().running,false);
  assert.equal(await readFile(file,'utf8'),old);
});

test('retired inbox cannot learn a binding or mark a fingerprint, replacement consumes it once',async t=>{
  const {watch,cdp,calls,file}=await fixture(t);
  const read=cdp.readUnreadDirectMessages;
  const pending=Promise.withResolvers();
  cdp.readUnreadDirectMessages=()=>pending.promise;
  const first=watch.pollChatOnce();
  watch.stopChatPoller();
  watch.syncChatPoller();
  pending.resolve(await read());
  const result=await first;
  assert.equal(result.handled,0);
  assert.deepEqual(calls,[]);
  const ledger=JSON.parse(await readFile(file,'utf8'));
  assert.deepEqual(ledger.friendBindings,{});
  assert.deepEqual(ledger.repliedFingerprints,[]);
  cdp.readUnreadDirectMessages=read;
  assert.equal((await watch.pollChatOnce()).handled,1);
  assert.equal((await watch.pollChatOnce()).handled,0);
  assert.equal(calls.length,1);
});

test('an obsolete CDP login failure cannot pause a replacement',async t=>{
  const {watch,cdp}=await fixture(t);
  cdp.readUnreadDirectMessages=async()=>({blocked:true,error:'stale login'});
  const task=watch.pollChatOnce();
  watch.syncChatPoller();
  await task;
  const snapshot=watch.getWatchSnapshot();
  assert.equal(snapshot.chatPoller.running,true);
  assert.equal(snapshot.ledger.pausedReason,'');
});

test('stop while opening a video prevents observation, reply, and later items',async t=>{
  const {watch,cdp,calls}=await fixture(t);
  let observed=0;
  cdp.readUnreadDirectMessages=async()=>({items:[{...message,sharedVideoId:'123456789012345'},{...message,fingerprint:'g'}]});
  cdp.openVideo=async()=>{watch.stopChatPoller();};
  cdp.observeVideo=async()=>{observed++;return {state:{title:'stale'}};};
  await watch.pollChatOnce();
  assert.equal(observed,0);
  assert.deepEqual(calls,[]);
  assert.deepEqual(watch.getWatchSnapshot().history,[]);
});

for (const kind of ['replace','pause']) test('pending model answer blocked after '+kind,async t=>{
  const {watch,aux,calls,social}=await fixture(t);
  aux.chatJson=async()=>{
    if(kind==='replace')watch.syncChatPoller();
    else social.paused=true;
    return {reply:'must not leave'};
  };
  await watch.pollChatOnce();
  assert.deepEqual(calls,[]);
});

test('admin disable retires running playback after persistence, never on a failed save',async()=>{
  const cfg={douyin:{enabled:true}};
  const calls=[];
  let fail=true;
  const route=createDouyinRoutes({
    ROOT:tmpdir(),getCfg:()=>cfg,readConfigObject:()=>({other:42}),
    atomicWriteJson:(_,value)=>{if(fail)throw Error('readonly');assert.equal(value.other,42);calls.push('saved');},
    douyinWatch:{syncChatPoller:()=>calls.push('sync'),getWatchSnapshot:()=>({}),
      stopAutonomousWatch:async()=>{assert.equal(cfg.douyin.enabled,false);calls.push('stop');}},
    douyinCdp:{getRuntimeStatus:async()=>({})}
  });
  const post=()=>route({method:'POST',headers:{}},{},new URL('http://localhost/api/douyin/config'),
    {readBody:async()=>({enabled:false}),sendJson:()=>{}});
  await assert.rejects(post(),/readonly/);
  assert.deepEqual(calls,[]);
  fail=false;
  await post();
  assert.deepEqual(calls,['saved','sync','stop']);
});

test('closing bridge invalidates Qzone timer callbacks and prevents Douyin timer reactivation',async t=>{
  const {watch}=await fixture(t);
  const tasks=[];
  const timer=fn=>{tasks.push(fn);return {unref(){}};};
  const calls=[];
  activateBridgeMode(false);
  let scheduler;
  const timeout=t.mock.method(globalThis,'setTimeout',timer);
  const interval=t.mock.method(globalThis,'setInterval',timer);
  try{
    scheduler=startQzoneScheduler({getCfg:()=>({qzone:{enabled:true,allowAutoSchedulePost:true,autoBrowseEnabled:true}}),log:()=>{}},
      async()=>{calls.push('post');},async()=>{calls.push('browse');});
    assert.equal(tasks.length,2);
    stopBridgeMode();
    for(const task of [...tasks])await task();
    assert.deepEqual(calls,[]);
    assert.equal(tasks.length,2);
    assert.equal(watch.syncChatPoller().running,false);
  }finally{
    timeout.mock.restore();
    interval.mock.restore();
    scheduler?.stopQzoneAutoScheduler();
  }
});
