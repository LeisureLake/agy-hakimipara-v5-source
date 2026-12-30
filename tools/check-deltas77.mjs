// Track each published module separately. A decrease elsewhere cannot cancel a new hotspot.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

function run(script,...args) {
  return JSON.parse(execFileSync(process.execPath,['tools/'+script,...args],{encoding:'utf8',maxBuffer:16*1024*1024}));
}
const baseline=new Map();
const lines=fs.readFileSync('docs/architecture77-modules.csv','utf8').trimEnd().split(/\r?\n/);
for(const line of lines.slice(1)) {
  // The machine-produced snapshot has no quoted or multiline fields. Fail closed on schema changes.
  const columns=line.split(',');
  assert.ok(!line.includes('"') && columns.length===21,'unexpected snapshot field');
  const file=columns[2];
  baseline.set(file,{peak:Number(columns[10]),io:Number(columns[16]),async:Number(columns[17])});
}
assert.equal(baseline.size,965);
const {calls}=run('audit-io-inventory76.mjs');
const totals=new Map();
for(const {file,group} of calls) {
  const key='src/core/'+file;
  const counts=totals.get(key)??{io:0,async:0};
  counts.io++;
  if(group!=='sync') counts.async++;
  totals.set(key,counts);
}
const regressions=[];
const modules=run('check-complexity74.mjs','--details');
for(const {file,peak} of modules) {
  const before=baseline.get(file)??{peak:0,io:0,async:0};
  const {io,async}=totals.get(file)??{io:0,async:0};
  if (peak>Math.max(29,before.peak) || io>before.io || async>before.async)
    regressions.push({file,before,after:{peak,io,async}});
  totals.delete(file);
}
console.log(JSON.stringify({files:modules.length,regressions,unmapped:[...totals.keys()]},null,2));
if(regressions.length || totals.size) process.exitCode=1;
