import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

function temporary(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'release86-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  return dir;
}

function scheduler(t) {
  const root=temporary(t);
  const file=path.join(root,'scripts/run-tests.mjs');
  fs.mkdirSync(path.dirname(file));
  const source=fs.readFileSync('src/scripts/run-tests.mts','utf8');
  fs.writeFileSync(file,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2023}}).outputText);
  return {root,file};
}

test('CI never quietly accepts skipped tests, local opt-in remains explicit',t=>{
  const {root,file}=scheduler(t);
  fs.writeFileSync(path.join(root,'skip.mjs'),"console.log('ℹ skipped 1')");
  const run=(args,extra={})=>spawnSync(process.execPath,[file,...args,'skip.mjs'],{
    cwd:root,encoding:'utf8',windowsHide:true,
    env:{...process.env,HAKIMI_REQUIRE_FULL:'',HAKIMI_TEST_GIT_REPO:'',HAKIMI_STRICT_NO_SKIP:'',...extra},
  });
  assert.equal(run([],{GITHUB_ACTIONS:'true'}).status,1);
  assert.equal(run(['--allow-skip'],{GITHUB_ACTIONS:''}).status,0);
  assert.equal(run(['--allow-skip'],{HAKIMI_STRICT_NO_SKIP:'1'}).status,1);
  assert.equal(run(['--allow-skip'],{HAKIMI_TEST_GIT_REPO:'invalid'}).status,1);
  assert.equal(run(['--allow-skip'],{HAKIMI_REQUIRE_FULL:'1'}).status,1);
});

test('strict inventory checks the 196 exact names and every result',async t=>{
  const api=await import(pathToFileURL(scheduler(t).file));
  const suites=JSON.parse(execFileSync('git',['-C','../agyhakimipara','show','v4.9.10:package.json'])).scripts.test.split(/\s+/).slice(2);
  const ok=suites.map(file=>({file,code:0,timedOut:false,signal:null,counts:{tests:1,pass:1}}));
  api.verifyFullReport(suites,suites,ok);
  for(const list of [suites.slice(1),[...suites,suites[0]],[...suites.slice(1),suites[1]]]){
    assert.throws(()=>api.verifyFullReport(suites,list,ok));
  }
  assert.throws(()=>api.verifyFullReport(suites,suites,ok.slice(1)));
  for(const patch of [{file:ok[1].file},{timedOut:true},{signal:'SIGTERM'},{code:1},
    ...['skipped','cancelled','fail','todo'].map(name=>({counts:{[name]:1}})),{counts:{tests:2,pass:1}}]){
    assert.throws(()=>api.verifyFullReport(suites,suites,[{...ok[0],...patch},...ok.slice(1)]));
  }
});
import {parseOptions,deliverPair,git,rev,checkOrigin,sourceLock} from './release-control.mjs';
import {validArtifactPath} from './release-artifact.mjs';

test('publication parameters fail closed and never imply publish',()=>{
  assert.deepEqual(parseOptions(['--target','beta']),{target:'beta',publish:false});
  for(const args of [[],['--target','test'],['--target','main','--publish','--dry-run'],
    ['--publish'],['--target','main','--force'],['--target','beta','--target','main']]){
    assert.throws(()=>parseOptions(args));
  }
  for(const name of ['../../.git/config','C:/user','state/key','src/config.json','docs/architecture85.md',
    'src/.git/HEAD','cat-workspace/.agents/plugins/qq-cat-runtime/config.json','node_modules/lib.js']){
    assert.equal(validArtifactPath(name),false,name);
  }
  assert.equal(validArtifactPath('src/v5/lite-runtime-mode.js'),true);
});

test('local bare destinations detect base changes and support private-only recovery',async t=>{
  const dir=temporary(t);
  const paths={source:path.join(dir,'private.git'),public:path.join(dir,'public.git')};
  git(dir,'init','-q','-b','main');
  git(dir,'config','user.email','test@localhost');
  git(dir,'config','user.name','Test');
  const commit=()=>{
    git(dir,'commit','-q','--allow-empty','-m','test');
    return rev(dir,'HEAD');
  };
  const base=commit(),source=commit(),artifact=commit();
  assert.equal(sourceLock(dir).commit,artifact);
  fs.writeFileSync(path.join(dir,'untracked'),'other');
  assert.throws(()=>sourceLock(dir));
  for(const p of Object.values(paths))git(dir,'clone','--quiet','--bare','--local','--no-hardlinks',dir,p);
  assert.throws(()=>checkOrigin(paths.source,'LeisureLake/agy-hakimipara-v5-source'));
  const ref=kind=>'refs/heads/'+(kind==='source'?'main':'beta');
  const readHead=kind=>rev(paths[kind],ref(kind));
  const set=(kind,value)=>git(paths[kind],'update-ref',ref(kind),value);
  for(const kind of Object.keys(paths))set(kind,base);
  const proposal={target:'beta',privateBase:base,publicBase:base,source,artifact,tree:rev(dir,'HEAD^{tree}')};
  const events=[];
  let fail=true;
  const options={proposal,approved:{...proposal},readHead,verify(){},record:key=>events.push(key),
    write(key){
      if(key==='public'&&fail)throw Error('simulated rejection');
      set(key,key==='source'?source:artifact);
    }};
  await assert.rejects(deliverPair({...options,verify(){throw Error('failed gate');}}));
  assert.equal(readHead('source'),base);
  await assert.rejects(deliverPair({...options,approved:{...proposal,tree:'other'}}));
  set('public',source);
  await assert.rejects(deliverPair(options),/branch-changed/);
  assert.deepEqual(events,[]);
  set('public',base);
  await assert.rejects(deliverPair(options),/simulated rejection/);
  assert.equal(readHead('public'),base);
  assert.deepEqual(events,['source']);
  fail=false;
  await deliverPair({...options,completed:true});
  assert.equal(readHead('public'),artifact);
  assert.deepEqual(events,['source','public']);
});
