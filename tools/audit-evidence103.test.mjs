import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {correlate,identify} from './window-evidence103.mjs';

const sample={event:'sample',seq:1,lagP95ms:5,lagP99ms:7,lagMaxMs:110,
 io:{calls:101,failures:2,slow:4,overflow:1,faults:{'other statSync ENOENT':1,'PRIVATE readFileSync PRIVATE':1},
 top:[{source:'src/bridge/bootstrap-fs-and-lock.js:43',op:'readFileSync',count:3,maxMs:22}]}};
const line=JSON.stringify(sample)+'\n';
test('soak correlation preserves denominators, overlap and tail uncertainty without leaking raw values',()=>{
 const row=fs.readFileSync(new URL('../docs/io88-traces.csv',import.meta.url),'utf8')
  .split('\n').find(x=>x.startsWith('78,')&&x.includes('readFileSync bridge/bootstrap-fs-and-lock.js:')).split(',');
 const digest=row[6];
 const x=correlate(line.replace('src/bridge/bootstrap-fs-and-lock.js:43','src/'+row[5].split(' ')[1].replace(/:\d+$/,''))+'{',new Map([['bridge/bootstrap-fs-and-lock.js',digest]]));
 assert.equal(x.sites[0].id,'78');
 assert.equal(x.sites[0].breaches,1);
 assert.deepEqual([x.calls,x.slow,x.unlistedSlow,x.failures,x.unlistedFailures,x.overflow,x.partial],[101,4,1,2,0,1,true]);
 assert.ok(!JSON.stringify(x).includes('PRIVATE'));
 assert.equal(correlate(line,new Map()).sites[0].id,null);
});
test('invalid windows, duplicate sequence, malformed counters and damaged complete lines fail closed',()=>{
 for(const text of [line+line,'{\n',line.replace('"seq":1','"seq":2'),line.replace('"slow":4','"slow":2')]){
  assert.throws(()=>correlate(text,new Map()));
 }
});
test('changed frozen output cannot be counted under previous fingerprint',t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'fingerprint-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(join(dir,'.runtime-ts/src'),{recursive:true});
 fs.writeFileSync(join(dir,'build.json'),'{"build":"wrong"}');
 assert.throws(()=>identify(dir),/frozen build mismatch/);
});
