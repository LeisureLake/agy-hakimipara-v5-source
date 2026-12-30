import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';
import {createExtensionMarket} from '../.runtime-ts/src/extension-market.js';
import {HOOK_TIMEOUT_MS} from '../.runtime-ts/src/v5/extension-common.js';
import {auditExtensionFileEntries} from '../.runtime-ts/src/extension-publisher.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
const run=promisify(execFile);
async function profile(t){
  const stateDir=await mkdtemp(join(tmpdir(),'dev-sdk-'));
  t.after(()=>rm(stateDir,{recursive:true,force:true,maxRetries:3}));
  const extensionsDir=join(stateDir,'extensions');
  await mkdir(extensionsDir);
  return {stateDir,extensionsDir,sandbox:true};
}
test('4.x single file command and hooks retain per-extension config, timeout and suppression',async t=>{
  const opts=await profile(t);
  await writeFile(join(opts.extensionsDir,'legacy.mjs'),"export default {id:'legacy',name:'Legacy',version:'1.0.0',settings:[{key:'greeting',type:'text',default:'test'}],"+
    "commands:{'/devcheck':({command,args,rawText,config,ownerHistory,otherHistory,secret})=>({handled:true,reply:[command,args,rawText,config.greeting,config.token,ownerHistory,otherHistory,secret].join('|')}),"+
    "'/broken':()=>{throw Error('unavailable')}},hooks:{onMessage:({text,config})=>text==='demo'?{block:true,reply:config.greeting}:{}}}");
  await writeFile(join(opts.extensionsDir,'other.mjs'),"export default {id:'other',name:'Other',settings:[{key:'token',type:'password',default:'private-marker'}]}");
  for(const initial of [true,false]){
    const mgr=createExtensionManager(opts);
    try {
      await mgr.init();
      if(initial)assert.equal((await mgr.updateConfig('legacy',{greeting:'ok'})).ok,true);
      assert.equal(mgr.getConfig('legacy').greeting,'ok');
      assert.equal((await mgr.runCommand('/devcheck ping',{sessionKey:'qq:group:10'})).reply,'/devcheck|ping|/devcheck ping|ok||||');
      assert.equal((await mgr.runCommand('/broken')).handled,false);
      assert.equal((await mgr.runHook('onMessage',{text:'demo',sessionKey:'qq:group:10'})).replies[0].reply,'ok');
      assert.equal(HOOK_TIMEOUT_MS,3000);
      if(!initial){
        mgr.setEnabled('legacy',false);
        assert.equal((await mgr.runCommand('/devcheck')).handled,false);
      }
    } finally { await mgr.close() }
  }
});

import {runInNewContext} from 'node:vm';
import {developerCheck} from '../.runtime-ts/src/v5/developer-check.js';
import {developerPack,developerUnpack} from '../.runtime-ts/src/v5/developer-zip.js';
import {createZipBuffer} from '../.runtime-ts/src/extension-zip.js';
const digest=data=>createHash('sha256').update(data).digest('hex');
const view=await readFile('.runtime-ts/public/views/market-developer.js','utf8');
// Expose only our trusted build's download function, never import the inspected project.
const sandbox={window:{},TextEncoder,TextDecoder,Uint8Array,DataView};
runInNewContext(view.replace('window.showDeveloper =','window.bundle=developerBundle; window.showDeveloper ='),sandbox);
const template=(lang,full=true)=>sandbox.window.bundle(lang,'# 隔离环境',full);
async function npm(cwd,...args){
  const npmPath=process.env.npm_execpath||join(process.execPath,'..','node_modules','npm','bin','npm-cli.js');
  const windows=process.platform==='win32';
  const result=await run(windows?process.execPath:'npm',windows?[npmPath,...args]:args,{
    cwd,windowsHide:true,timeout:30000,env:{...process.env,npm_config_offline:'true',npm_config_audit:'false',npm_config_fund:'false'},
  });
  assert.ok(!result.stderr.includes('ERR!'));
}
for(const lang of ['ts','js'])test('BETA offline SDK '+lang+' runs six commands and installs via actual extension market',async t=>{
  const opts=await profile(t);
  const project=join(opts.stateDir,'hello-hakimi');
  const data=template(lang);
  const files=await developerUnpack(data);
  assert.ok(files.has(lang==='ts'?'index.ts':'index.mjs'));
  assert.equal(files.has('node_modules'),false);
  for(const [name,value] of files){
    await mkdir(join(project,name,'..'),{recursive:true});
    await writeFile(join(project,name),value);
  }
  for(const file of ['README.md','REQUEST.md','docs/AI-DEVELOPMENT-GUIDE.md','docs/API.md','docs/PERMISSIONS.md','docs/QUICKSTART.md','docs/SUBMIT.md'])assert.ok(files.has(file));
  await npm(project,'ci');
  if(lang==='ts'){
    const tsc=join(process.cwd(),'node_modules','typescript','bin','tsc');
    await writeFile(join(project,'contract.ts'),[
      "import type { CommandContext, Plugin } from './sdk.d.ts';",
      "import plugin from './index.ts';",
      'const contract:Plugin = plugin;',
      "type Actual = Parameters<(typeof plugin.commands)['/hello-kit']>[0];",
      "const caller: CommandContext={command:'/hello-kit',rawText:'/hello-kit',args:'',config:{note:'ok'},sessionKey:'qq:group:10'};",
      'const delivered:Actual=caller;const expected:CommandContext=delivered;',
      "contract.commands?.['/hello-kit']?.(expected);"
    ].join('\n'));
    await run(process.execPath,[tsc,'--noEmit','--strict','--allowImportingTsExtensions','--module','NodeNext','contract.ts'],{cwd:project});
  }
  for(const command of ['dev','test','check','build','pack'])await npm(project,'run',command);
  const archive=await readFile(join(project,'plugin.zip'));
  const runtime=await developerUnpack(archive);
  assert.deepEqual([...runtime.keys()].sort(),['LICENSE','README.md','extension.json','index.mjs']);
  const result=developerCheck(runtime);
  assert.deepEqual(result.findings.map(row=>row.rule),['LOCAL01']);
  const audit=auditExtensionFileEntries('hello-hakimi',new Map([...runtime].map(([p,b])=>[p,Buffer.from(b)])));
  assert.deepEqual(audit.errors,[]);
  let network=0;
  const manager=createExtensionManager(opts);
  try{
    await manager.init();
    const market=createExtensionMarket({extensionManager:manager,pluginVersion:'5.0.0-beta.1',fetcher:async()=>{network++;throw Error('offline')}});
    const installed=await market.installLocal({zipBase64:archive.toString('base64'),fileName:'hello-hakimi.zip'});
    assert.equal(installed.ok,true,installed.error);
    await manager.reload();
    assert.equal((await manager.runCommand('/hello-kit')).reply,'你好，插件作者！');
    assert.equal((await manager.runCommand('普通消息')).handled,false);
    assert.equal((await manager.updateConfig('hello-hakimi',{note:'local'})).ok,true);
    await manager.reload();
    assert.equal((await manager.runCommand('/hello-kit')).reply,'local');
    const preview=await market.inspectForPublish('hello-hakimi',{autoFix:false,persistChanges:false});
    assert.equal(preview.ok,true,preview.error);
    assert.equal(manager.setEnabled('hello-hakimi',false).ok,true);
    assert.equal((await manager.runCommand('/hello-kit')).handled,false);
    assert.equal((await market.remove('hello-hakimi',{allowLocal:true})).ok,true);
    assert.equal(network,0);
  }finally{await manager.close()}
  const bad=new Map(runtime);
  bad.set('index.mjs',Buffer.from('export default {'));
  await writeFile(join(project,'broken.zip'),developerPack(bad));
  await assert.rejects(npm(project,'run','check','--','broken.zip'));
  const badReport=JSON.parse(await readFile(join(project,'report.json'),'utf8'));
  assert.ok(badReport.findings.some(row=>row.rule==='LOCAL02'));
  t.diagnostic(JSON.stringify({lang,sdk:digest(data),plugin:digest(archive),template:digest(template(lang,false))}));
});
test('inspection never imports code, rejects undeclared access and hides matching secret text',async()=>{
  const files=await developerUnpack(template('js'));
  const archive=new Map(['index.mjs','extension.json','README.md','LICENSE'].map(k=>[k,files.get(k)]));
  const text='sk-'+'e'.repeat(35);
  archive.set('index.mjs',Buffer.from("throw Error('side effect');fetch('"+text+"');export default {}"));
  const report=developerCheck(archive);
  assert.deepEqual(report.findings.map(row=>row.rule),['SEC01','CAP01','LOCAL01']);
  assert.equal(JSON.stringify(report).includes(text),false);
  archive.set('extension.json',Buffer.from('{'));
  assert.ok(developerCheck(archive).findings.some(r=>r.rule==='MAN01'));
});
test('ZIP validation covers deflate, damaged data, traversal, links, aliases and size limits',async()=>{
  const files=new Map([['index.mjs',Buffer.from('export default {}')]]);
  const bytes=createZipBuffer(files);
  assert.equal(Buffer.from((await developerUnpack(bytes)).get('index.mjs')).toString(),'export default {}');
  const basic=Buffer.from(developerPack(files));
  const start=basic.readUInt32LE(basic.length-6);
  for(const [at,number] of [[start+38,0xa0000000],[start+24,52428801],[0,0],[14,0]]){
    const broken=Buffer.from(basic);
    broken.writeUInt32LE(number,at);
    await assert.rejects(developerUnpack(broken));
  }
  const many=new Map(Array.from({length:501},(_,i)=>[String(i),new Uint8Array()]));
  assert.throws(()=>developerPack(many));
  for(const name of ['../x','a\\b','/abs','C:fake','iNDEX.mjs','index.mjs/file','NUL.txt'])
    assert.throws(()=>developerPack(new Map([...files,[name,new Uint8Array()]])));
  await assert.rejects(developerUnpack(new Uint8Array(20971521)));
});

test('pinned sing-cover author contract loads with menu and retained settings, reacts to disable without invoking service',async t=>{
  const opts=await profile(t);
  const pin='0169d308a15d46ef653d45cd5d1766f4657e8663';
  const root=join(opts.extensionsDir,'sing-cover');
  const data=new Map();
  await mkdir(root);
  for(const name of ['extension.json','index.mjs']){
    const {stdout}=await run('git',['-C','../agyhakimipara','show',pin+':extensions/sing-cover/'+name],{encoding:'buffer'});
    await writeFile(join(root,name),stdout);
    data.set(name,stdout);
  }
  for(const first of [true,false]){
    const mgr=createExtensionManager(opts);
    try {
      await mgr.init();
      const plugin=mgr.getMenuCatalog().find(item=>item.id==='sing-cover');
      assert.ok(plugin.commands.includes('/唱歌状态'));
      assert.equal(plugin.version,'1.0.4');
      if(first)assert.equal((await mgr.updateConfig('sing-cover',{ownerOnly:false})).ok,true);
      assert.equal(mgr.getConfig('sing-cover').ownerOnly,false);
      if(!first){
        assert.equal(mgr.setEnabled('sing-cover',false).ok,true);
        assert.equal(mgr.getMenuCatalog().some(item=>item.id==='sing-cover'),false);
      }
    }finally{await mgr.close()}
  }
  t.diagnostic('sing-cover manifest and entry ZIP sha256 '+digest(developerPack(data)));
});

import {runHookWithDeadline} from '../.runtime-ts/src/extensions/hook-deadline.js';
test('hook deadline aborts outstanding work and preserves the timeout error',async()=>{
  let cancelled=0;
  await assert.rejects(runHookWithDeadline(signal=>new Promise(resolve=>{
    signal.addEventListener('abort',()=>{cancelled++;resolve('late')},{once:true});
  }),20),{code:'EPLUGIN_HOOK_TIMEOUT'});
  assert.equal(cancelled,1);
});
