import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setImmediate as tick} from 'node:timers/promises';
import {commitMigration,runMigrationRequest} from '../.runtime-ts/src/v5/migration-files.js';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'transaction104-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:5}));
 const dir=path.join(root,'roles');
 fs.mkdirSync(dir);
 const files=Array.from({length:64},(_,i)=>({target:'card'+i+'.md',text:'after-'+i}));
 for(const [i,f] of files.entries())fs.writeFileSync(path.join(dir,f.target),'before-'+i);
 let published=0;
 const send=()=>runMigrationRequest(request=>commitMigration(root,path.join(root,'config.json'),files,request),()=>published++);
 function check(prefix,expected){
  assert.equal(published,expected);
  assert.equal(fs.readdirSync(dir).length,64);
  for(const [i,f] of files.entries())assert.equal(fs.readFileSync(path.join(dir,f.target),'utf8'),prefix+i);
  assert.deepEqual(fs.readdirSync(root).filter(name=>/^\.hakimi-import-(stage-|pending)/.test(name)),[]);
 }
 return {root,send,check};
}

// Give the first four staging writes controlled completion order without relying on disk timing.
function observe(t,onSync,onClosed){
 const m={started:0,closed:0,peak:0,flushed:[]};
 const open=fs.promises.open;
 m.spy=t.mock.method(fs.promises,'open',async(file,...args)=>{
  const index=++m.started;
  m.peak=Math.max(m.peak,m.started-m.closed);
  const h=await open(file,...args);
  const sync=h.sync.bind(h),close=h.close.bind(h);
  h.sync=async()=>{
   await onSync(index,m);
   await sync();
   m.flushed.push(path.basename(file));
  };
  h.close=async()=>{
   await close();
   m.closed++;
   onClosed(index,m);
  };
  return h;
 });
 return m;
}

test('64 cards refill a free staging slot while the first fsync is outstanding', {timeout:15000}, async t=>{
 const {send,check}=fixture(t);
 const hold=Promise.withResolvers();
 let progressed=false;
 const m=observe(t,async (i,state)=>{
  if(i===1){
   await hold.promise;
   await tick();
   progressed=state.started>4;
  }
 },(i,state)=>{if(state.closed===3)hold.resolve()});
 await send();
 check('after-',1);
 assert.ok(progressed,'the first slow fsync blocked the next work item');
 assert.equal(m.peak,4);
 assert.equal(m.closed,129);
 assert.equal(new Set(m.flushed).size,129);
 for(let i=0;i<64;i++)assert.ok(m.flushed.includes(i+'.old'));
 assert.ok(m.flushed.includes('plan.json'));
});

test('staging failure stops new writes, drains pending handles before cleanup and releases writer', {timeout:15000},async t=>{
 const {send,check}=fixture(t);
 const hold=Promise.withResolvers();
 const fault=Object.assign(Error('synthetic fsync failure'),{code:'ENOSPC'});
 const m=observe(t,async i=>{
  if(i===1)throw fault;
  await hold.promise;
  await tick();
 },i=>{if(i===1)hold.resolve()});
 const rm=fs.promises.rm;
 const counts=[];
 const cleanup=t.mock.method(fs.promises,'rm',async(file,...args)=>{
  if(path.basename(file).startsWith('.hakimi-import-stage-'))counts.push(m.started-m.closed);
  return rm(file,...args);
 });
 await assert.rejects(send,err=>err===fault);
 assert.deepEqual(counts,[0]);
 assert.equal(m.started,4);
 assert.equal(m.closed,m.started);
 check('before-',0);
 m.spy.mock.restore();
 cleanup.mock.restore();
 await send();
 check('after-',1);
});

test('failed journal retirement after 64-card cutover restores every prior byte before retry',async t=>{
 const {root,send,check}=fixture(t);
 const pending=path.join(root,'.hakimi-import-pending');
 const rename=fs.renameSync;
 let injected=false;
 t.mock.method(fs,'renameSync',(from,to)=>{
  if(from===pending&&!injected){
   injected=true;
   assert.equal(fs.readFileSync(path.join(root,'roles','card63.md'),'utf8'),'after-63');
   for(let i=0;i<64;i++)assert.equal(fs.readFileSync(path.join(pending,i+'.old'),'utf8'),'before-'+i);
   throw Object.assign(Error('synthetic retirement failure'),{code:'EBUSY'});
  }
  return rename(from,to);
 });
 await assert.rejects(send,/synthetic retirement failure/);
 assert.ok(injected);
 check('before-',0);
 await send();
 check('after-',1);
});
