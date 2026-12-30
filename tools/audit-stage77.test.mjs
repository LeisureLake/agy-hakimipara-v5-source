import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { copyToStage, rollbackTrackedFiles } from '../.runtime-ts/src/v5/update-io.js';
import { createRelativeSyncFilter } from '../.runtime-ts/src/v5/update-base.js';

function fixture(t) {
  const dir=fs.mkdtempSync(join(tmpdir(),'stage77-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const src=join(dir,'src'), dst=join(dir,'stage');
  fs.mkdirSync(src);
  return {dir,src,dst};
}
test('private copy preserves bytes, ignores filtered files and yields to other work',async t=>{
  const {src,dst,dir}=fixture(t);
  fs.mkdirSync(join(src,'node_modules'));
  for(const item of ['a.bin','b.tmp','c.bak','node_modules/p']) fs.writeFileSync(join(src,item),Buffer.from([0,255,1]));
  let tick=false;
  queueMicrotask(()=>{tick=true;});
  const copy=copyToStage(src,dst,dir,createRelativeSyncFilter(src));
  assert.equal(fs.existsSync(join(dst,'a.bin')),false);
  await copy;
  assert.equal(tick,true);
  assert.deepEqual(fs.readdirSync(dst),['a.bin']);
  assert.deepEqual(fs.readFileSync(join(dst,'a.bin')),Buffer.from([0,255,1]));
  fs.writeFileSync(join(dst,'a.bin'),'existing');
  await assert.rejects(copyToStage(src,dst,dir));
  assert.equal(fs.readFileSync(join(dst,'a.bin'),'utf8'),'existing');
});
test('staging cannot reach another tree via a directory link',async t=>{
  const {src,dst,dir}=fixture(t);
  const outside=join(dir,'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(join(outside,'record'),'keep');
  fs.symlinkSync(outside,join(src,'external'),'junction');
  await copyToStage(src,dst,dir);
  assert.deepEqual(fs.readdirSync(dst),[]);
  fs.symlinkSync(outside,join(dst,'alias'),'junction');
  await assert.rejects(copyToStage(src,join(dst,'alias','child'),dst));
  assert.deepEqual(fs.readdirSync(outside),['record']);
});
test('rollback removes created entries in reverse and preserves nonempty directories after a failure',async t=>{
  const {src,dir}=fixture(t);
  const child=join(src,'child');
  fs.mkdirSync(child);
  const files=['a','b'].map(name=>join(child,name));
  files.forEach(f=>fs.writeFileSync(f,'data'));
  const visited=[];
  const errors=await rollbackTrackedFiles({createdFiles:files,createdDirs:[child],overwritten:[]},src,dir,({rel})=>{
    visited.push(rel);
    if (rel==='child/a') throw new Error('fixture failure');
  });
  assert.deepEqual(visited,['child/b','child/a','child']);
  assert.equal(errors.length,1);
  assert.match(errors[0],/child\/a.*fixture failure/);
  assert.deepEqual(fs.readdirSync(child),['a']);
});
