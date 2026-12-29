// Isolated business-level paths for the round 88 I/O ledger. No transport or publish request.
import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
import {tmpdir} from 'node:os';
import fs from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const runtime=resolve(process.env.IO_RUNTIME91||'.runtime-ts','src');
const moduleUrl=name=>pathToFileURL(join(runtime,name+'.js')).href;
const load=name=>import(moduleUrl(name));
function fixture(t){
  const root=fs.mkdtempSync(join(tmpdir(),'io91-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

test('140/141 channel cold start enforces exhausted quota and refuses damaged records without sending',async t=>{
  const state=fixture(t),file=join(state,'chat-bot-quota.json');
  const now=new Date(2026,8,15,12).getTime();
  t.mock.timers.enable({apis:['Date'],now});
  const scope='ext:bot~telegram:fixture:dm:12';
  const quota=JSON.stringify({day:new Date(now).toDateString(),counts:{[scope]:1}});
  const botUrl=JSON.stringify(moduleUrl('chat-bots'));
  // Supply only the public connect option. Both the channel and the quota
  // implementation are unmodified, including allowlists and local time checks.
  const adapter='data:text/javascript,'+encodeURIComponent(
    'import {createChatBots as create} from '+botUrl+';export {watchBotTurn} from '+botUrl+';'+
    'export const createChatBots=options=>globalThis.__quotaFixture91(create,options);');
  const channel=moduleUrl('bridge/v5-companion-generic')+'?quota91';
  const hooks=registerHooks({resolve(spec,ctx,next){
    if(ctx.parentURL===channel&&spec==='../chat-bots.js')return {url:adapter,shortCircuit:true};
    return next(spec,ctx);
  }});
  let createChannelRuntime;
  try {({createChannelRuntime}=await import(channel))}finally{hooks.deregister()}
  const reads=[],exists=fs.existsSync,read=fs.readFileSync;
  t.mock.method(fs,'existsSync',(p,...args)=>{if(p===file)reads.push('exists');return exists(p,...args)});
  t.mock.method(fs,'readFileSync',(p,...args)=>{if(p===file)reads.push('read');return read(p,...args)});
  for(const text of [quota,'{']){
    fs.writeFileSync(file,text);
    let fake=false,received=0,sends=0,saves=0;
    globalThis.__quotaFixture91=(create,options)=>{
      fake=true;
      return create({...options,connect:{telegram:async (_config,_signal,receive)=>{
        received++;
        receive({chat:'12',user:'12',bot:'fixture',text:'synthetic',id:'1',group:false},()=>{sends++},true);
      }}});
    };
    const cfg={};
    const {genericAdapter:{bots}}=createChannelRuntime({STATE_DIR:state,getCfg:()=>cfg,log(){},
      atomicWriteJson(){saves++},redactKnownTokensOnly:s=>s,hasKnownTokenFragment:()=>false},cfg,()=>null);
    delete globalThis.__quotaFixture91;
    assert.ok(fake,'fixture transport must be installed before apply');
    try {
      bots.apply('telegram',{enabled:true,persist:false,dm:true,users:['12'],rates:{[scope]:{daily:1}}});
      assert.equal(received,1);
      assert.equal(bots.status('telegram').includes('计数不可用'),text==='{');
      assert.deepEqual(bots.history('telegram'),[]);
    } finally {bots.close()}
    assert.equal(sends,0);
    assert.equal(saves,0);
    assert.equal(read(file,'utf8'),text);
  }
  assert.deepEqual(reads,['exists','read','exists','read']);
});

test('163 wake planning resolves the local fallback only for an allowed self portrait',async t=>{
  const {createWakeMediaHints}=await load('bridge/v5-wake-media-hints');
  const avatar=join(fixture(t),'portrait.png');
  let allowed=true,lookups=0;
  const build=createWakeMediaHints({
    cfg:{socialV2:{sticker:{enabled:false}}},resolveSessionRole:()=>null,
    refImageStore:{matchByText:()=>[],getStudioConfig:()=>({provider:'agy'}),
      imagegenGuard:{isSessionWhitelisted:()=>({allowed})}},
    agyDailySchedule:{getActiveStudioLinkText:()=>''},resolveSelfAvatarPath:()=>{lookups++;return avatar},
    v2ToolEnabled:key=>key==='sendGeneratedImage'
  },()=>false,()=>({isAgyNativeStudio:true}));
  const query='请画一张你自己的自画像';
  const plan=()=>build({key:'private:12',reason:'direct',contextQuery:query,providerActive:false,
    st:{unread:[{plain:query,text:query}]},scopedSt:{recentMessages:[]},activeRole:'猫猫',useDiet:true});
  assert.deepEqual(plan().turnRefs,[]);
  fs.writeFileSync(avatar,'fixture');
  const refs=plan().turnRefs;
  assert.equal(refs[0]?.filePath,avatar);
  assert.equal(refs[0].isSelf,true);
  allowed=false;
  assert.deepEqual(plan().turnRefs,[]);
  assert.equal(lookups,2);
});

test('356 nested reparse point is refused before unlink, normal files can still be removed',async t=>{
  const {uninstallCrossPetArtPack}=await load('pet-art-store');
  const stateDir=fixture(t),outside=fixture(t);
  const pack=join(stateDir,'pet-assets','crosspet-art'),nested=join(pack,'tail');
  fs.mkdirSync(pack,{recursive:true});
  fs.writeFileSync(join(outside,'keep'),'outside');
  fs.symlinkSync(outside,nested,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>uninstallCrossPetArtPack({stateDir}),/重解析点|符号链接/);
  assert.equal(fs.readFileSync(join(outside,'keep'),'utf8'),'outside');
  assert.ok(fs.lstatSync(nested).isSymbolicLink());
  fs.unlinkSync(nested);
  fs.writeFileSync(join(pack,'LICENSE'),'fixture');
  assert.equal(uninstallCrossPetArtPack({stateDir}).ok,true);
  assert.equal(fs.existsSync(pack),false);
});

test('587 failed schedule publication removes the staging file and preserves the previous config',async t=>{
  const {createAgyDailySchedule}=await load('agy-daily-schedule');
  const rootDir=fixture(t),file=join(rootDir,'state','agy-schedule','config.json');
  const scheduler=createAgyDailySchedule({rootDir});
  scheduler.updateConfig({enabled:false});
  const before=fs.readFileSync(file);
  let temp;
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file){temp=from;throw Object.assign(Error('fixture busy'),{code:'EBUSY'})}
    return rename(from,to);
  });
  assert.throws(()=>scheduler.updateConfig({enabled:true}),{code:'EBUSY'});
  assert.ok(temp&&temp.endsWith('.tmp'));
  assert.equal(fs.existsSync(temp),false);
  assert.deepEqual(fs.readFileSync(file),before);
});

test('678 cross-volume config import marks the staged swap and rolls back after an interrupted local replace',async t=>{
  const {createConfigSnapshotManager,MIGRATION_BUNDLE_FORMAT:format}=await load('config-snapshots');
  const dataDir=fixture(t),configPath=join(fixture(t),'other.json');
  const before='{"rev":1}\r\n';
  fs.writeFileSync(configPath,before);
  const manager=createConfigSnapshotManager({dataDir,configPath});
  const bundle={format,config:{rev:2},slang:['fixture']};
  const rename=fs.renameSync;
  let fail=true,marked=0;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===configPath&&dirname(from)!==dirname(to))
      throw Object.assign(Error('cross-device fixture'),{code:'EXDEV'});
    if(to===from+'.applying')marked++;
    if(to===configPath&&fail){fail=false;throw Error('interrupted replacement')}
    return rename(from,to);
  });
  assert.throws(()=>manager.importMigrationBundle(bundle),/interrupted replacement/);
  assert.equal(fs.readFileSync(configPath,'utf8'),before);
  assert.equal(fs.existsSync(join(dataDir,'slang.json')),false);
  assert.equal(marked,1);
  const {backupId}=manager.importMigrationBundle(bundle);
  assert.deepEqual(JSON.parse(fs.readFileSync(configPath)),bundle.config);
  manager.restoreSnapshot(backupId);
  assert.deepEqual(JSON.parse(fs.readFileSync(configPath)),{rev:1});
  assert.equal(marked,3);
  assert.deepEqual(fs.readdirSync(dirname(configPath)),['other.json']);
});

test('X024/X025 publisher inspects indexed legacy directory and file without writing or uploading',async t=>{
  const {createExtensionPublisher}=await load('extension-publisher');
  const extensionsDir=fixture(t),stateDir=fixture(t);
  const records=[{id:'folder-id',fileName:'legacy/index.mjs',isDirectory:true},{id:'single-id',fileName:'old.mjs',isDirectory:false}];
  fs.mkdirSync(join(extensionsDir,'legacy'));
  let requests=0;
  const publisher=createExtensionPublisher({stateDir,extensionManager:{extensionsDir,list:()=>records},
    probeGhTokenFn:null,fetcher:async()=>{requests++;throw Error('offline')}});
  for(const record of records){
    const path=join(extensionsDir,record.fileName);
    const meta={id:record.id,api:1,name:record.id,version:'1.0.0',module:'daily',capabilities:[]};
    const body='export default '+JSON.stringify(meta);
    fs.writeFileSync(path,body);
    if(record.isDirectory)fs.writeFileSync(join(dirname(path),'extension.json'),JSON.stringify(meta));
    const result=await publisher.inspectForPublish(record.id,{autoFix:false,persistChanges:false});
    assert.equal(result.id,record.id);
    assert.equal(result.wasSingleFile,!record.isDirectory);
    assert.equal(result.diskChanged,false);
    assert.equal(result.sortedEntries.find(([k])=>k==='index.mjs')[1].toString(),body);
    assert.equal(fs.readFileSync(path,'utf8'),body);
  }
  assert.equal(requests,0);
});