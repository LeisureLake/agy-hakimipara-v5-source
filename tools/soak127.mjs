// Run in a private copy. Full mode retains the original three stages and thresholds.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {summarize} from './soak-report89.mjs';

assert.ok(fs.existsSync('.isolated91')&&!fs.existsSync('.git'));
for(const file of ['build.json','lite.jsonl','STOP','idle.jsonl','supplement.jsonl'])assert.ok(!fs.existsSync(file),file);
fs.writeFileSync('coordinator.json',JSON.stringify({pid:process.pid,start:new Date()}),{flag:'wx'});
async function run(args,output,env={}){
  const fd=fs.openSync(output,'a');
  try{
    const child=spawn(process.execPath,args,{stdio:['ignore',fd,'inherit'],env:{...process.env,...env}});
    const [code,signal]=await once(child,'close');
    assert.equal(signal,null);
    assert.equal(code,0,output+' exit '+code);
  }finally{fs.closeSync(fd)}
}
async function lite(){
  await run(['tools/bench-lite86.mjs'],'lite.jsonl',{
    HAKIMI_LITE127:'1',HAKIMI_SOAK89_SECONDS:'259200',HAKIMI_SOAK89_INTERVAL:'60',
    LITE86_SAMPLES:'4',LITE86_ROUNDS:'1',HAKIMI_SOAK89_STOP:path.resolve('STOP')
  });
  const report=summarize(fs.readFileSync('lite.jsonl','utf8'));
  fs.writeFileSync('lite-report.json',JSON.stringify(report,null,2));
  assert.ok(report.continuous72h&&report.windows===4320&&!report.overBudget&&!report.overflow);
}
async function supplement(){
  const suites=['water112','channels75','extension106','inference125','sleep126','dlq126'];
  const start=Date.now();
  for(let i=0;i<288;i++){
    const due=start+i*900000;
    while(Date.now()<due){
      assert.ok(!fs.existsSync('STOP'));
      await wait(Math.min(30000,due-Date.now()));
    }
    const file='batch-'+i+'.tap';
    await run(['--test','--test-reporter=tap','--test-concurrency=1',...suites.map(s=>'tools/audit-'+s+'.test.mjs')],file);
    const tap=fs.readFileSync(file,'utf8');
    const count=Number(tap.match(/^# tests (\d+)/m)?.[1]);
    assert.ok(count>=suites.length&&Number(tap.match(/^# pass (\d+)/m)?.[1])===count);
    fs.appendFileSync('supplement.jsonl',JSON.stringify({at:new Date(),round:i+1,count})+'\n');
  }
}
const results=await Promise.allSettled([run(['tools/soak91.mjs'],'full.log'),lite(),supplement()].map(async job=>{
  try{await job}catch(error){console.error(new Date(),error);throw error}
}));
assert.ok(results.every(r=>r.status==='fulfilled'));
