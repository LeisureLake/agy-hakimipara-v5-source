// Validate synthetic evidence only. Startup and synthetic hits are not production coverage.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

function records(name){
 const [header,...rows]=fs.readFileSync('docs/'+name+'.csv','utf8').trimEnd().split(/\r?\n/);
 const fields=header.split(',');
 return rows.map(row=>{
  const data=row.split(',');
  assert.equal(data.length,fields.length,name+' malformed record');
  return Object.fromEntries(fields.map((k,i)=>[k,data[i]]));
 });
}

export function verifyLedger(audit) {
 const entries=records('io88-ledger');
 const traces=records('io88-traces');
 const reviewed=new Map(entries.map(row=>[row.id,row]));
 assert.equal(entries.length,audit.length);
 assert.equal(reviewed.size,entries.length);
 for(const [group,count] of [['A',241],['B',804],['C',8]]) {
  assert.equal(entries.filter(row=>row.group===group).length,count,'lost cohort '+group);
 }
 const calls=new Map(),digests=new Map();
 for(const row of traces){
  const point=reviewed.get(row.id);
  assert.ok(point?.current,'no active site for '+row.id);
  const [,js]=row.js.split(' ');
  const name=js.split(':')[0];
  assert.ok(!name.includes('..')&&!path.isAbsolute(name));
  const expected=point.current.split(':')[0].slice(9).replace(/\.mts$/,'.mjs').replace(/\.ts$/,'.js');
  assert.equal(name,expected,'mismatched module for '+row.id);
  assert.ok(row.stack.endsWith(js),'wrong stack endpoint');
  if(!digests.has(name)){
   const source=fs.readFileSync(path.join('.runtime-ts/src',name),'utf8').replaceAll('\r\n','\n');
   digests.set(name,createHash('sha256').update(source).digest('hex'));
  }
  assert.equal(row.normalizedJs,digests.get(name),'changed compiled source '+name);
  assert.ok(+row.calls>0&&+row.us>=+row.maxUs&&+row.maxUs>=+row.p95us);
  calls.set(row.id,(calls.get(row.id)??0)+Number(row.calls));
 }
 for(const site of audit){
  const row=reviewed.get(site.id);
  assert.equal(row.current,site.current);
  assert.equal(row.siteHash,site.signature);
  assert.equal(row.moduleHash,site.moduleHash);
  assert.equal(Number(row.calls),calls.get(site.id)??0,'count mismatch '+site.id);
 }
 console.log('Verified',traces.length,'synthetic traces at',calls.size,'distinct sites');
}
