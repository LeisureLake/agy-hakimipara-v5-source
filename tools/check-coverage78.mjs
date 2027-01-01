// The old suites may load a module without entering its critical behavior.
import fs from 'node:fs';
import {join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const targets=new Set([
  'v5/role-management.js#prepareRoleChange',
  'bridge/bootstrap-fs-and-lock.js#recoverRoleChange',
  'routes/console-ops-hub.js#displaySessionKind',
  'v5/qq-wake.js#bindDeliveredCursor',
  'v5/qq-turn.js#prepareProvider',
  'bridge/v5-owner-state.js#mergeSiblingOwnerProactiveInto',
  'bridge/bili-and-reminder-scheduler.js#dispatchBiliWakePrompt',
  'platform-key.js#parseAllowedGroupIds',
  'platform-key.js#parseStoredSessionScope',
  'voice-core.js#watchAudioProcess',
  'companion-state.js#saveState',
  'routes/social-v2-wake-and-wait.js#buildFriendProactivePayload',
  'bridge/v5-media-video.js#sendFastPokeV2',
  'bridge/v5-lifecycle-accounting.js#recordSessionUsage',
]);
const tests=fs.readdirSync('tools').filter(f=>/^audit-.*(?:77|78)\.test\.mjs$/.test(f)).sort().map(f=>join('tools',f));
assert.ok(tests.length>=9);
tests.push(join('tools','audit-maintenance107.test.mjs'));
fs.mkdirSync('.data',{recursive:true});
const dir=fs.mkdtempSync(resolve('.data','critical-coverage-'));
const result=spawnSync(process.execPath,['--test','--test-reporter=tap',...tests],{
  env:{...process.env,NODE_V8_COVERAGE:dir},encoding:'utf8',windowsHide:true,timeout:180000,
});
if(result.error)throw result.error;
if(result.status!==0)console.error(result.stdout,result.stderr);
assert.equal(result.status,0);
for(const metric of ['cancelled','skipped','todo','fail'])assert.ok(result.stdout.replaceAll('\r','').includes('# '+metric+' 0\n'),metric);
const count=Number(result.stdout.match(/^# pass (\d+)$/m)?.[1]);
assert.ok(count>=57,'missing expected 77/78/107 cases');
const root=resolve('.runtime-ts','src');
const hits=new Map();
for(const file of fs.readdirSync(dir).filter(n=>n.endsWith('.json'))){
  for(const script of JSON.parse(fs.readFileSync(join(dir,file),'utf8')).result){
    if(!script.url.startsWith('file:'))continue;
    const absolute=fileURLToPath(script.url);
    if(!absolute.startsWith(root+sep))continue;
    const name=absolute.slice(root.length+1).replaceAll('\\','/');
    for(const fn of script.functions){
      const key=name+'#'+fn.functionName;
      if(!targets.has(key)||!fn.ranges[0]?.count)continue;
      if(!hits.has(key))hits.set(key,new Set());
      for(const r of fn.ranges)if(r.count>0)hits.get(key).add(r.startOffset+'-'+r.endOffset);
    }
  }
}
const missing=[...targets].filter(t=>!hits.has(t));
console.log(JSON.stringify({tests:count,positiveRanges:Object.fromEntries([...hits].map(([k,v])=>[k,v.size])),missing},null,2));
assert.deepEqual(missing,[]);
