import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {commitMigration,runMigrationRequest,recoverMigration} from '../.runtime-ts/src/v5/migration-files.js';

function fixture(t) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mix99-'));
 t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:5}));
 const dir=path.join(root,'roles');
 fs.mkdirSync(dir);
 const file=name=>path.join(dir,name);
 const keep=file('other.md'),first=file('card0.md');
 const files=Array.from({length:64},(_,i)=>({target:'card'+i+'.md',text:'new-'+i}));
 for(const n of ['other.md','README.md',...files.map(x=>x.target)])fs.writeFileSync(file(n),'prior');
 const send=()=>runMigrationRequest(request=>commitMigration(root,path.join(root,'config.json'),files,request));
 return {root,dir,keep,first,send,file};
}
const id=f=>fs.lstatSync(f,{bigint:true}).ino;
const read=f=>fs.readFileSync(f,'utf8');
function renameHook(t,fn){
 const original=fs.renameSync;
 return t.mock.method(fs,'renameSync',(a,b)=>{fn(a,b);return original(a,b);});
}

test('mixed import bounds renames and keeps a concurrent in-place edit on the same file',async t=>{
 const {dir,keep,first,send}=fixture(t);
 const inode=id(keep);
 const spy=renameHook(t,a=>{if(a===dir)fs.writeFileSync(keep,'edit')});
 await send();
 assert.ok(spy.mock.calls.length<=4,'expected directory publication');
 assert.equal(id(keep),inode);
 assert.equal(read(keep),'edit');
 assert.equal(fs.statSync(keep).nlink,1);
 assert.equal(read(first),'new-0');
});

test('atomic replacement of a retained card at the last rename cancels the batch',async t=>{
 const {root,dir,keep,first,send}=fixture(t);
 const tmp=path.join(root,'tmp');
 fs.writeFileSync(tmp,'user');
 const original=fs.renameSync;
 renameHook(t,a=>{if(a===dir)original(tmp,keep)});
 await assert.rejects(send);
 assert.equal(read(keep),'user');
 assert.equal(read(first),'prior');
});

for(const situation of ['unsupported','extra','linked','alias','directory','large']){
 test('mixed import keeps per-file journal for '+situation,async t=>{
  const {file,keep,first,send}=fixture(t);
  if(situation==='unsupported'){
   const link=fs.promises.link;
   let calls=0;
   t.mock.method(fs.promises,'link',async(a,b)=>{
    if(++calls===2)throw Object.assign(Error('denied'),{code:'EPERM'});
    return link(a,b);
   });
  }
  if(situation==='extra')fs.writeFileSync(file('keep.txt'),'untouched');
  if(situation==='linked')fs.linkSync(keep,file('another.md'));
  if(situation==='alias')fs.renameSync(file('card0.md'),file('CARD0.md'));
  if(situation==='directory')fs.mkdirSync(file('dir.md'));
  if(situation==='large')for(let i=0;i<22;i++)fs.writeFileSync(file('unused'+i+'.md'),'unused');
  const count=fs.statSync(keep).nlink;
  const spy=t.mock.method(fs,'renameSync');
  await send();
  assert.ok(spy.mock.calls.length>=64);
  assert.equal(read(first),'new-0');
  assert.equal(read(keep),'prior');
  assert.equal(fs.statSync(keep).nlink,count);
 });
}

for(const phase of ['before','after'])test('interrupted mixed publication restores selected cards '+phase+' cutover',async t=>{
 const {root,keep,first,send}=fixture(t);
 const inode=id(keep);
 const pending=path.join(root,'.hakimi-import-pending');
 let stop=false;
 const spy=renameHook(t,a=>{
  if(stop||(phase==='before'?path.basename(a)==='roles.next':a===pending)){
   stop=true;
   throw Error('interrupted');
  }
 });
 await assert.rejects(send);
 spy.mock.restore();
 const manifest=path.join(pending,'plan.json');
 const plan=JSON.parse(read(manifest));
 assert.ok(plan.roleSwap);
 fs.writeFileSync(manifest,JSON.stringify({...plan,pid:2147483646}));
 recoverMigration(root);
 assert.equal(read(first),'prior');
 assert.equal(id(keep),inode);
 assert.equal(fs.statSync(keep).nlink,1);
 await send();
 assert.equal(read(first),'new-0');
});
