import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {check,git,hash,json,lines,rev,ReleaseError} from './release-control.mjs';
import {validateRegression,verifyInstall} from './release-artifact.mjs';

function npmCli(){
  const exe=fs.realpathSync(process.execPath);
  const locations=[
    process.env.npm_execpath,path.join(path.dirname(exe),'node_modules/npm/bin/npm-cli.js'),
    path.resolve(path.dirname(exe),'../lib/node_modules/npm/bin/npm-cli.js'),'/usr/share/nodejs/npm/bin/npm-cli.js',
  ];
  const npm=locations.find(file=>file&&path.basename(file)==='npm-cli.js'&&fs.existsSync(file));
  check(npm,'missing-npm');
  return npm;
}

export function recorder(report,dir) {
  const save=()=>fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
  function gate(cwd,label,argv,env={},options={}) {
    const record={name:label,command:argv.join(' '),started:new Date().toISOString()};
    report.gates.push(record);
    console.log('Running '+label);
    save();
    const [program,...args]=argv;
    if(program==='npm')args.unshift(npmCli());
    const file=program==='npm'||program==='node'?process.execPath:program;
    const r=spawnSync(file,args,{env,cwd,windowsHide:true,maxBuffer:128*1024*1024,timeout:options.timeout??1800000});
    const output=Buffer.concat([r.stdout??Buffer.alloc(0),r.stderr??Buffer.alloc(0)]).toString().replace(/\x1b\[[0-9;]*m/g,'');
    record.elapsedMs=Date.now()-Date.parse(record.started);
    record.code=r.status;
    record.signal=r.signal;
    record.error=r.error?.code;
    record.outputSha256=hash(output);
    const counts=Object.fromEntries([...output.matchAll(/^(?:ℹ|#)\s+(tests|pass|fail|skipped|cancelled|todo)\s+(\d+)\s*$/gm)].map(m=>[m[1],Number(m[2])]));
    if(counts.tests!==undefined) record.counts=counts;
    if(r.status!==0) {
      record.failedAt=[...new Set([...output.matchAll(/\b(?:tools|scripts|src|dist)\/[\w\-./]+\.(?:m?[tj]s|cts)(?::\d+)?/g)].map(m=>m[0]))].slice(0,8);
      record.errors=[...new Set([...output.matchAll(/\b(?:TS\d+|E[A-Z]{3,}|AssertionError|SyntaxError|TypeError)\b/g)].map(m=>m[0]))].slice(0,8);
    }
    save();
    if(!options.observe)check(r.status===0&&!r.signal&&!r.error,'gate-'+label);
    if(counts.tests!==undefined&&!options.observe)check(counts.tests===counts.pass&&!counts.fail&&!counts.skipped&&!counts.todo&&!counts.cancelled,'counts-'+label);
    return {output: r.stdout?.toString()??'',record};
  }
  return {gate,save};
}

function inventory(source,report,dir,gate,env) {
  const {output}=gate(source,'module-inventory',['node','tools/verify-maintenance.mts','--details'],env);
  const m=JSON.parse(output);
  fs.writeFileSync(path.join(dir,'modules.json'),output);
  report.modules=m.summary;
  const {summary:s}=m;
  check(s.files>0&&s.files===s.atLeast95&&!s.functionsOver150&&!s.filesWithFunctionOver1000&&!s.sourceFilesOver1000&&!s.emptyCatches,'module-limits');
  const io=gate(source,'io-inventory',['node','tools/audit-io-inventory76.mjs'],env);
  fs.writeFileSync(path.join(dir,'io.json'),io.output);
  report.io=JSON.parse(io.output).counts;
}
function sourceSteps(source) {
  const steps=[
    ['node','--version'],['npm','--version'],['git','--version'],['ffmpeg','-version'],
    ['npm','ci','--no-audit','--no-fund'],['npm','run','baseline'],
    ['npm','run','build:standalone'],['npm','run','build'],['npm','run','check:boundaries'],
    ['node','tools/check-blocking94.mjs'],['node','tools/check-complexity74.mjs'],['node','tools/check-focus79.mjs'],
    ['node','tools/audit-io-inventory76.mjs','--check'],['node','tools/check-deltas77.mjs'],['npm','run','check:quality'],
    ['node','tools/check-maintenance80.mjs'],['node','tools/check-runtime81.mjs'],
    ['node','--import','./dist/test-environment.js','--test','dist/tests/*.test.js'],
    ['node','--test','--test-concurrency=1','tools/audit-*.test.mjs','tools/audit-storage.mjs','tools/audit-wechat-map.mjs','tools/review-*.test.mjs'],
    ['node','tools/verify-migration-v4910.mjs'],['node','dist/standalone-check.js'],
    ['node','tools/verify-browser78.mjs'],['node','tools/verify-browser79.mjs'],
    ['node','tools/bench-manifest80.mjs'],['node','tools/bench-poll81.mjs'],['node','tools/bench-pack83.mjs'],
    ['node','tools/bench-delivery.mjs'],['node','tools/bench-workload79.mjs'],['node','tools/bench-wake79.mjs'],
    ['npm','--prefix','.runtime-ts','run','perf:gate'],['npm','--prefix','.runtime-ts','run','perf:soak','--','20']
  ];
  // Keep new standalone checks in sync with source CI. The full glob above already includes the historical audit groups.
  const workflow=fs.readFileSync(path.join(source,'.github/workflows/source-ci.yml'),'utf8');
  for(const match of workflow.matchAll(/^\s*- run: (node tools\/[\w.-]+\.mjs(?: --[\w-]+)*)\s*$/gm)){
    if(!steps.some(s=>s.join(' ')===match[1]))steps.push(match[1].split(' '));
  }
  if(process.platform==='win32'){
    for(const check of ['verify-browser81','verify-owner-browser86','verify-lite86','verify-developer88','verify-console88','verify-pet90','verify-appearance90','verify-sidebar-glass90','verify-journey94'])
      steps.push(['python','-X','utf8','tools/'+check+'.py']);
  }
  return steps;
}

function storeRegression(file,dir,label,pin,report,start) {
  const r=json(file);
  check(fs.statSync(file).mtimeMs>=start-1000,'stale-report');
  if(label==='windows'){
    check(Date.parse(r.stamp)>=start-1000&&r.passed===196&&r.skipped===0&&r.fixtureHashes,'tag-result');
  }
  validateRegression(r,pin);
  const filename=label+'.json';
  fs.writeFileSync(path.join(dir,filename),JSON.stringify(r,null,2)+'\n');
  report[label]={filename,passed:r.results.length,failed:0,skipped:0,cancelled:0,timedOut:0,todo:0,missing:0,registry:r.registry,
    subtests:r.results.reduce((sum,row)=>sum+(row.counts.tests??0),0),exitCodeOnly:r.results.filter(row=>row.counts.tests===undefined).length};
}

export function sourceGates({source,report,dir,gate,env,repo,pin,oldFile}){
  check(process.versions.node.split('.')[0]==='24','requires-node24');
  const steps=sourceSteps(source);
  for(const [i,args] of steps.entries()){
    // Chrome needs Windows known-folder locations to initialize. Browser tests use
    // disposable user-data directories and offline pages, never the default profile.
    const browser=process.platform==='win32' && args.some(name=>/^tools\/verify-(?:browser|owner-browser|lite|developer|console|pet|appearance|sidebar-glass|journey)\d+\.(?:mjs|py)$/.test(name));
    const runtime=browser?{...env,APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA,USERPROFILE:process.env.USERPROFILE}:env;
    const result=gate(source,'source-'+(i+1),args,runtime);
    if(i<4)report.versions[args[0]]=lines(result.output)[0]?.split(' ').slice(0,3).join(' ');
  }
  inventory(source,report,dir,gate,env);
  const started=Date.now();
  if(process.platform==='win32') {
    const run=gate(source,'windows-release',['npm','run','check:release:windows'],env,{observe:true});
    const file=path.join(source,'dist/tag-4910-with-singer.json');
    if(fs.existsSync(file)){
      const result=json(file);
      report.failedGroups=result.results?.filter(r=>r.code||r.signal||r.timedOut||r.counts?.skipped).map(r=>r.file);
      fs.copyFileSync(file,path.join(dir,'windows-attempt.json'));
    }
    check(run.record.code===0,'windows-release');
    storeRegression(file,dir,'windows',pin,report,started);
  } else if(process.platform==='linux') {
    const file=path.join(source,'dist/linux-tag.json');
    gate(source,'linux-release',['npm','--prefix','.runtime-ts','test'],{
      ...env,HAKIMI_TEST_GIT_REPO:repo,HAKIMI_REQUIRE_FULL:'1',HAKIMI_TEST_REPORT:file
    });
    storeRegression(file,dir,'linux',pin,report,started);
  } else throw new ReleaseError('unsupported-platform');
  gate(source,'source-clean',['git','diff','--check'],env);
  check(!git(source,'status','--porcelain').length,'candidate-mutated');
  check(rev(source,'HEAD')===report.source.commit,'candidate-head-changed');
  return verifyInstall(path.join(source,'.runtime-ts'),oldFile,true);
}

export async function stageGates({source,scratch,work,clean,report,dir,gate,env,repo,pin,oldFile}) {
  const privacy=gate(work,'tracked-privacy',['node','scripts/privacy-scan.mjs','--tracked-only','--json'],env,{observe:true});
  const p=JSON.parse(privacy.output);
  report.privacy={tracked:p.scanned,hits:p.findings.length,source:p.source,rules:[...new Set(p.findings.map(f=>f.rule))]};
  check(privacy.record.code===0&&p.source==='git ls-files'&&p.findings.length===0&&p.scanned===report.stage.tracked,'privacy-scan');
  const history=gate(work,'history-privacy',['node','scripts/privacy-scan.mjs','--tracked-only','--history','--json'],env,{observe:true});
  const h=JSON.parse(history.output);
  report.privacy.historyHits=h.findings.length;
  check(history.record.code===0&&!h.findings.length&&h.historyScanned,'history-privacy');
  report.beforeInstall=await verifyInstall(clean,oldFile,false);
  gate(clean,'install',['npm','ci','--no-audit','--no-fund'],env);
  report.afterInstall=await verifyInstall(clean,oldFile,true);
  gate(clean,'offline-imports',['node','src/bridge.js','--check-imports'],env);
  gate(clean,'runtime',['npm','run','check:runtime'],env);
  if(process.platform==='win32'){
    gate(source,'packaged-developer-center',['python','-X','utf8','tools/verify-developer88.py'],{
      ...env,APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA,
      USERPROFILE:process.env.USERPROFILE,HAKIMI_DEVELOPER_PACKAGE:clean
    });
  }
  if(report.preserved?.includes('scripts/test-second-batch.mjs'))
    gate(clean,'main-374',['node','scripts/run-tests.mjs','scripts/test-second-batch.mjs'],env);
  const start=Date.now(),file=path.join(scratch,'stage-results.json');
  const trial=gate(clean,'package-tests',['npm','test'],{
    // Keep the staged Windows timing probes isolated from other suites too.
    ...env,...(process.platform==='win32'?{HAKIMI_TEST_CONCURRENCY:'1'}:{}),
    HAKIMI_TEST_GIT_REPO:repo,HAKIMI_REQUIRE_FULL:'1',HAKIMI_VERIFY_TRACKED:'1',HAKIMI_TEST_REPORT:file
  },{observe:true});
  if(fs.existsSync(file)){
    const result=json(file);
    report.failedPackageGroups=result.results?.filter(r=>r.code||r.signal||r.timedOut||r.counts?.skipped).map(r=>r.file);
    fs.copyFileSync(file,path.join(dir,'package-attempt.json'));
  }
  check(trial.record.code===0,'package-tests');
  storeRegression(file,dir,'package',pin,report,start);
  check(git(work,'write-tree').toString().trim()===report.stage.tree,'stage-mutated');
}
