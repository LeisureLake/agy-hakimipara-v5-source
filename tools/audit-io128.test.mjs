import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createIdentityResolver} from '../.runtime-ts/src/identity-links.js';
import {createContactRefresh} from '../.runtime-ts/src/bridge/v5-contacts-refresh.js';
import {createSessionDisplay} from '../.runtime-ts/src/bridge/v5-contacts-display.js';
import {runMigrationRequest,commitMigration} from '../.runtime-ts/src/v5/migration-files.js';

test('owner resolution reads the optional map only after local evidence is exhausted',()=>{
 let reads=0, directory=null;
 const resolver=createIdentityResolver({
  getWechatFriends:()=>[{platform:'wechat',nickname:'known',id:9123}],
  getWechatIdMap:()=>{reads++;return directory}
 });
 assert.equal(resolver.resolveOwnerWechatUid(),'');
 assert.equal(resolver.resolveWechatUid('wechat:private:4201'),'4201');
 assert.equal(resolver.resolveWechatUid('known'),'9123');
 assert.equal(resolver.resolveWechatUid('new',null),'');
 assert.equal(reads,0);
 assert.equal(resolver.resolveWechatUid('new'),'');
 directory={'p:new':{id:7002}};
 assert.equal(resolver.resolveWechatUid('new'),'7002');
 directory=null;
 assert.equal(resolver.resolveWechatUid('new'),'');
 assert.equal(reads,3);
});

test('explicit QQ display skips irrelevant map probes and still guards a shared group number',()=>{
 const ids=()=>({groups:new Set(),friends:new Set()});
 const qqEntityIds=ids(),wechatEntityIds=ids();
 const groupMap=new Map();
 let seeds=0;
 const {resolveSessionDisplayMetaImpl:show}=createSessionDisplay({
  qqEntityIds,wechatEntityIds,memContactsCache:{groupMap},getSocialV2:()=>null
 },{
  contactPauses:{qq:{},wechat:{}},wechatIdMapNames:{friends:new Map(),groups:new Map([['808','WX']])},
  seedWechatEntityIdsFromIdMap(){seeds++;wechatEntityIds.groups.add('808')}
 });
 for(let i=0;i<10;i++){
  assert.deepEqual(show('qq:private:808'),{});
  assert.deepEqual(show('qq:group:808'),{});
 }
 assert.equal(seeds,0);
 groupMap.set('808','WX');
 assert.deepEqual(show('qq:group:808'),{});
 assert.equal(seeds,1);
 assert.equal(show('wechat:group:808').displayName,'WX');
 assert.equal(show('group:808').displayName,'WX');
});

function partialBatch(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'partial128-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:5}));
 const dir=path.join(root,'roles');
 fs.mkdirSync(dir);
 const card=i=>path.join(dir,'card'+i+'.md');
 for(let i=0;i<64;i++)fs.writeFileSync(card(i),'prior-'+i);
 const files=Array.from({length:16},(_,i)=>({target:'card'+i+'.md',text:'after-'+i}));
 const send=()=>runMigrationRequest(request=>commitMigration(root,path.join(root,'config.json'),files,request));
 return {root,dir,card,send};
}

test('16 updates with 48 retained cards bound synchronous publication while preserving concurrent edits',async t=>{
 const {dir,card,send}=partialBatch(t);
 const prior=fs.statSync(card(61),{bigint:true}).ino;
 const rename=fs.renameSync;
 const swaps=t.mock.method(fs,'renameSync',(from,to)=>{
  if(from===dir)fs.writeFileSync(card(61),'edited');
  rename(from,to);
 });
 await send();
 assert.equal(swaps.mock.calls.length,4);
 for(let i=0;i<64;i++){
  assert.equal(fs.readFileSync(card(i),'utf8'),i===61?'edited':(i<16?'after-':'prior-')+i);
  assert.equal(fs.statSync(card(i)).nlink,1);
 }
 assert.equal(fs.statSync(card(61),{bigint:true}).ino,prior);
});

test('late replacement among 48 retained cards aborts and leaves all selected cards intact',async t=>{
 const {root,dir,card,send}=partialBatch(t);
 const replace=path.join(root,'edited');
 fs.writeFileSync(replace,'user');
 const rename=fs.renameSync;
 t.mock.method(fs,'renameSync',(from,to)=>{
  if(from===dir)rename(replace,card(60));
  rename(from,to);
 });
 await assert.rejects(send);
 for(let i=0;i<64;i++)assert.equal(fs.readFileSync(card(i),'utf8'),i===60?'user':'prior-'+i);
});

test('contact refresh seeds once and empty group lists need no second disk probe',async()=>{
 let seeds=0;
 const cache={
  seedContactsCacheFromDiskImpl(){seeds++},
  getContactsCacheControls(){seeds++;return {paused:{qq:{},wechat:{}},epoch:0}},
  contactPauses:{qq:{}}
 };
 const refresh=createContactRefresh({memContactsCache:{},getCfg:()=>({}),getBot:()=>null,getWechatBot:()=>null},cache);
 await refresh.getMemContactsCached();
 await refresh.ensureMissingGroupNames([]);
 assert.equal(seeds,1);
});
