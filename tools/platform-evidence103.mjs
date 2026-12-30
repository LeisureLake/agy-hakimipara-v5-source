import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {appendFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {consume,csv,loc,mapJs,scan} from './audit-io88.mjs';

const posix = ['519','520','X056','X057','X058'];
const targets = {
  win32:['521'],
  linux:[...posix,'429'],
  darwin:[...posix,'201','280','281','282','283','426','X036']
};
const expected = targets[process.platform];
assert.ok(expected,'unsupported native platform');
const source = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const all = csv(readFileSync('docs/V5-SYNC-IO-AUDIT.csv','utf8'));
const remaining = new Map(scan('.').map(s=>[loc(s),s]));
const sites = new Map();
for (const row of all.filter(r=>r.current)) {
  const site = remaining.get(row.current);
  assert.ok(site && row.call===site.name && row.signature===site.signature &&
    row.moduleHash===site.moduleHash && !sites.has(row.id),'stale or ambiguous site '+row.id);
  sites.set(row.id,site);
  remaining.delete(row.current);
}
assert.equal(remaining.size,0);
if (process.argv[2]==='--collect') collect(process.argv[3]);
else sample();

function sample() {
  mkdirSync('.data',{recursive:true});
  const output = mkdtempSync(join('.data','platform103-'));
  const traces = join(output,'raw');
  mkdirSync(traces);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,'artifact='+output+'\n');
  const result = spawnSync(process.execPath,[
    '--import','./tools/profile-io86.mjs','--test','--test-concurrency=1','--test-reporter=tap',
    'tools/audit-extra93.test.mjs',join(import.meta.dirname,'platform103.test.mjs')
  ],{env:{...process.env,HAKIMI_IO_PROFILE:traces},encoding:'utf8',timeout:120000});
  if (result.error) throw result.error;
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  const total = process.platform==='darwin'?10:8;
  const counts = Object.fromEntries(['tests','pass','fail','cancelled','skipped','todo'].map(key=>
    [key,Number(result.stdout.match(new RegExp('^# '+key+' (\\d+)$','m'))?.[1])]));
  const clean = result.status===0 && !result.signal && Object.entries(counts).every(([key,value])=>
    value===(key==='tests'||key==='pass'?total:0));
  const {records,unknown,details} = consume(sites,traces,'.runtime-ts/src');
  const missing = expected.filter(id=>!records.get(id)?.calls);
  const protectedPath = records.get('355')?.calls >= 2 && !records.has('356') &&
    /^ok \d+ - art uninstall refuses nested reparse points/m.test(result.stdout);
  const passed = clean && !missing.length && !unknown.length && protectedPath;
  const report = {
    source,platform:process.platform,arch:process.arch,node:process.version,at:new Date().toISOString(),
    passed,clean,counts,expected,missing,unknown,protectedPath,
    observations:details.filter(x=>expected.includes(x.id)).map(x=>({
      ...x,sourceLocation:loc(sites.get(x.id)),signature:sites.get(x.id).signature,
      moduleHash:sites.get(x.id).moduleHash,
      evidence:x.id==='201'?'native-with-injected-directory-EMFILE':'native-synthetic'
    }))
  };
  writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log({output,passed,clean,missing,unknown,protectedPath});
  if (!passed) process.exitCode=1;
}

// Verify downloaded reports without merging synthetic data into the production ledger.
function collect(root) {
  const {table,normalized} = mapJs(sites,'.runtime-ts/src');
  const byPlatform = new Map();
  const seen = new Set();
  for (const dir of readdirSync(root,{withFileTypes:true}).filter(x=>x.isDirectory())) {
    const report = JSON.parse(readFileSync(join(root,dir.name,'report.json'),'utf8'));
    assert.equal(report.source,source,'different commit');
    const platform = report.platform;
    assert.ok(Object.hasOwn(targets,platform) && !byPlatform.has(platform),'unexpected or duplicate runner');
    assert.ok(report.passed===true && report.clean===true && report.protectedPath===true);
    assert.deepEqual(report.unknown,[]);
    assert.deepEqual(report.missing,[]);
    assert.deepEqual(report.expected,targets[platform]);
    const ids = new Set();
    for (const row of report.observations) {
      const site = sites.get(row.id);
      assert.ok(site && table.get(row.js)===row.id && row.sourceLocation===loc(site));
      assert.equal(row.signature,site.signature);
      assert.equal(row.moduleHash,site.moduleHash);
      assert.equal(row.normalizedJs,normalized.get(row.js.split(' ')[1].split(':')[0]));
      assert.ok(row.stack.endsWith(row.js.split(' ')[1]) && Number.isInteger(row.calls) && row.calls>0);
      assert.equal(row.evidence,row.id==='201'?'native-with-injected-directory-EMFILE':'native-synthetic');
      ids.add(row.id);
      seen.add(row.id);
    }
    assert.deepEqual(ids,new Set(targets[platform]));
    byPlatform.set(platform,report);
  }
  assert.equal(byPlatform.size,3,'need one successful report per OS');
  assert.equal(seen.size,14);
  const result = {source,sites:[...seen].sort(),guardOnly:'356',reports:Object.fromEntries(byPlatform)};
  writeFileSync(join(root,'combined.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log('Verified 14 distinct native synthetic sites including 1 injected fault and a separate #356 refusal check');
}
