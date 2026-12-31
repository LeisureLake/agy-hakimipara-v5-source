import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createExtensionManager, extensionHostControls } from '../.runtime-ts/src/extensions-loader.js';

const id='counter116', command='/count116';
const ctx={sessionKey:'group:101', userId:'123'};
async function setup(t,sandbox,version='1'){
  const root=await mkdtemp(path.join(tmpdir(),'plugin116-'));
  const options={stateDir:path.join(root,'state'),extensionsDir:path.join(root,'extensions'),sandbox};
  await mkdir(options.extensionsDir);
  const file=path.join(options.extensionsDir,id+'.mjs');
  const install=v=>writeFile(file,`export default {id:'counter116',version:'${v}',name:'Counter',
    hostAccess:['storage','model','media'],commands:{'/count116':({args})=>({handled:true,
      hostRequest:args==='model'?{kind:'model',prompt:'brief'}:args==='face'?{kind:'face',id:14}:
        {kind:'increment',key:'count',sessionKey:'private:100'}}),
    '/legacy116':()=>({handled:true,reply:'legacy'})}}`);
  await install(version);
  const manager=createExtensionManager(options);
  t.after(async()=>{await manager.close();await rm(root,{recursive:true,force:true,maxRetries:4})});
  await manager.init();
  return {manager,install,options};
}

for(const sandbox of [true,false])test('command host lifecycle, grants and scopes sandbox='+sandbox,async t=>{
  const {manager:m,options}=await setup(t,sandbox);
  const run=(key=ctx.sessionKey)=>m.runCommand(command,{...ctx,sessionKey:key});
  assert.equal((await m.runCommand('/legacy116',ctx)).reply,'legacy');
  assert.equal((await run()).reply,'插件未获授权或当前会话不可用');
  assert.equal((await extensionHostControls(m).setHostAccess(id,['unknown'])).ok,false);
  assert.equal((await extensionHostControls(m).setHostAccess(id,['storage'])).ok,true);
  assert.equal((await run()).reply,'1');
  assert.equal((await run('private:100')).reply,'1');
  assert.equal((await run('group:102')).reply,'1');
  assert.equal((await run('')).reply,'插件未获授权或当前会话不可用');
  assert.deepEqual((await Promise.all([run(),run()])).map(x=>x.reply).sort(),['2','3']);
  await m.close();
  const next=createExtensionManager(options);
  try {
    await next.init();
    assert.equal((await next.runCommand(command,ctx)).reply,'4');
    await extensionHostControls(next).setHostAccess(id,[]);
    assert.equal((await next.runCommand(command,ctx)).reply,'插件未获授权或当前会话不可用');
    next.setEnabled(id,false);
    assert.equal((await next.runCommand(command,ctx)).handled,false);
  } finally {await next.close()}
});

import {createExtensionsAndStickersRoutes} from '../.runtime-ts/src/routes/extensions-and-stickers.js';
import {copyFile,utimes} from 'node:fs/promises';
import {verifyPluginRuntimeFiles} from '../.runtime-ts/src/install-manifest.js';
import '../.runtime-ts/src/plugin-host-worker.mjs';

const cfg={enabled:true,backend:'openai-compatible',openaiBaseUrl:'https://provider.invalid/v1',openaiChatModel:'fixture',openaiApiKey:'fake-key'};
test('console grant is tied to reviewed entry, face is revocable, model uses host accounting',async t=>{
  const {manager:m,install}=await setup(t,true);
  const route=createExtensionsAndStickersRoutes({extensionManager:m,ROOT:m.stateDir,cfg:{}});
  const fingerprint=m.list().find(x=>x.id===id).fingerprint;
  async function grant(granted){
    let value;
    await route({method:'POST',headers:{}},{},new URL('http://localhost/api/extensions/access'),{
      readBody:async()=>({id,granted,fingerprint}),sendJson:v=>{value=v},
    });
    return value;
  }
  assert.equal((await grant(['media','model'])).ok,true);
  const face=await m.runCommand(command+' face',ctx);
  assert.equal(face.face,14);
  assert.equal(face.checkCurrentTarget(),true);
  const bills=[];
  extensionHostControls(m).bindPluginAccounting(()=>cfg,(key,event)=>bills.push([key,event.data.usage]),async(url,opts)=>{
    assert.equal(url.href,'https://provider.invalid/v1/chat/completions');
    assert.equal(opts.redirect,'error');
    assert.deepEqual(JSON.parse(opts.body).messages,[{role:'user',content:'brief'}]);
    return Response.json({usage:{prompt_tokens:9,completion_tokens:2},choices:[{message:{content:'ok'}}]});
  });
  assert.equal((await m.runCommand(command+' model',ctx)).reply,'ok');
  assert.deepEqual(bills,[['plugin:'+id,{inputTokens:9,outputTokens:2}]]);
  assert.equal((await grant([])).ok,true);
  assert.equal(face.checkCurrentTarget(),false);
  await install('2');
  await m.reload();
  assert.equal((await grant(['storage'])).ok,false);
  assert.deepEqual(m.list().find(x=>x.id===id).granted,[]);
});

test('disabling while awaiting a model cancels work and suppresses late delivery',async t=>{
  const {manager:m}=await setup(t,true);
  const {promise,resolve}=Promise.withResolvers();
  await extensionHostControls(m).setHostAccess(id,['model']);
  extensionHostControls(m).bindPluginAccounting(()=>cfg,()=>assert.fail('unexpected bill'),async(url,{signal})=>{
    resolve(signal);
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  const task=m.runCommand(command+' model',ctx);
  const signal=await promise;
  m.setEnabled(id,false);
  assert.equal(signal.aborted,true);
  assert.equal((await task).reply,'');
});

test('pilot preserves sessions across uninstall, migrates a legacy key and never restores a grant automatically',async t=>{
  const {manager:m,options}=await setup(t,false);
  const dir=path.join(options.extensionsDir,'session-counter');
  await mkdir(dir);
  const file=path.join(dir,'index.mjs');
  await writeFile(path.join(dir,'extension.json'),JSON.stringify({id:'session-counter',version:'1.0.0',api:1,entry:'index.mjs'}));
  await writeFile(file,"export default {id:'session-counter',name:'Old',hostAccess:['storage'],commands:{'/old':()=>({handled:true,hostRequest:{kind:'increment',key:'total'}})}}");
  await m.reload();
  assert.equal((await extensionHostControls(m).setHostAccess('session-counter',['storage'])).ok,true);
  assert.equal((await m.runCommand('/old',ctx)).reply,'1');
  const pilot=new URL('../resources/docs/guides/plugin-development/sdk/session-counter.mjs',import.meta.url);
  await copyFile(pilot,file);
  // The legacy directory loader identifies an update by its maximum mtime.
  const updated=new Date(Date.now()+3000);
  await utimes(file,updated,updated);
  await m.reload();
  assert.equal((await m.runCommand('/计数',ctx)).reply,'插件未获授权或当前会话不可用');
  await extensionHostControls(m).setHostAccess('session-counter',['storage']);
  assert.equal((await m.runCommand('/计数',ctx)).reply,'2');
  assert.equal((await m.updateConfig('session-counter',{remind:true})).ok,true);
  const tick=()=>m.runHook('onTick',{nowMs:new Date(2026,1,1,9,0).getTime(),minuteKey:'fixture'},{tickAllowlist:['session-counter']});
  assert.equal((await tick()).deliveries.length,1);
  await rm(dir,{recursive:true});
  await m.reload();
  assert.equal(m.canRunTick('session-counter'),false);
  await mkdir(dir);
  await copyFile(pilot,file);
  await m.reload();
  assert.equal((await m.runCommand('/查数',ctx)).reply,'插件未获授权或当前会话不可用');
  await extensionHostControls(m).setHostAccess('session-counter',['storage']);
  assert.equal((await m.runCommand('/查数',ctx)).reply,'2');
});

test('a failed legacy config rename leaves no temporary file or false disable',async t=>{
  const {manager:m,options}=await setup(t,false);
  await mkdir(path.join(options.stateDir,'extensions-state.json'),{recursive:true});
  assert.equal(m.setEnabled(id,false).ok,false);
  assert.equal((await m.runCommand('/legacy116',ctx)).reply,'legacy');
  assert.throws(()=>verifyPluginRuntimeFiles(options.stateDir,{requireFull:false}));
});

import {createPluginServices} from '../.runtime-ts/src/v5/plugin-services.js';
test('no file/URL injection, quota bypass or cross-plugin capability transfer',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'services116-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const filePath=path.join(dir,'entry.mjs');
  await writeFile(filePath,'export default {}');
  const service=createPluginServices(dir,()=>true);
  const row=id=>({id,version:'1',hostAccess:['storage','media'],filePath,fileName:'entry.mjs'});
  const rows=new Map(['alpha','bravo'].map(id=>[id,row(id)]));
  await service.refresh(rows);
  for(const id of rows.keys())await service.setHostAccess(id,['media','storage']);
  const snapshot=service.capture();
  const exec=(req,id='alpha',key='group:5')=>service.execute(id,req,key,snapshot);
  assert.equal((await exec({kind:'set',key:'x',value:'my value'})).reply,'my value');
  assert.equal((await exec({kind:'get',key:'x'},'bravo')).reply,'暂无记录');
  assert.equal((await exec({kind:'get',key:'x'},'alpha','wechat:group:5')).reply,'暂无记录');
  assert.equal((await exec({kind:'set',key:'x',value:'z'.repeat(1001)})).reply,'插件服务暂不可用');
  assert.equal((await exec({kind:'get',key:'x'})).reply,'my value');
  assert.equal((await exec({kind:'remove',key:'x'})).reply,'已删除');
  for(const key of ['__proto__','constructor','../escape'])assert.equal((await exec({kind:'increment',key})).reply,'插件服务暂不可用');
  for(const base64 of ['file:///tmp/x','https://invalid','A'.repeat(262148)])assert.equal((await exec({kind:'image',base64})).image,undefined);
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR28AAAAASUVORK5CYII=';
  const image=await exec({kind:'image',base64:png});
  assert.equal(image.image,'base64://'+png);
  service.close();
  assert.equal(image.checkCurrentTarget(),false);
});

import {createIncomingExtensions} from '../.runtime-ts/src/bridge/incoming-extensions.js';

test('QQ command binds the actual inbound key and carries a live send guard through the transport queue', async t=>{
  const {manager:m}=await setup(t,true);
  const calls=[];
  await extensionHostControls(m).setHostAccess(id,['media']);
  const run=createIncomingExtensions({
    extensionManager:m,sendToQQ:async(...args)=>calls.push(args),
    getCurrentMode:()=> 'reserved2',sanitizeDisplayName:s=>s,redactSensitiveText:s=>s,log:()=>{},
  });
  const text=command+' face';
  await run({key:'group:200',id:'200',kind:'group',event:{user_id:123},plainContent:text,textContent:text,
    cfg:{},ticket:{},receivedAt:Date.now(),incomingChannel:'qq',resolvedAtNames:new Map()});
  assert.equal(calls.length,1);
  const [scope,body,options]=calls[0];
  assert.equal(scope,'group:200');
  assert.equal(body,'');
  assert.deepEqual(options.segments,[{type:'face',data:{id:14}}]);
  assert.equal(options.checkCurrentTarget(),true);
  await extensionHostControls(m).setHostAccess(id,[]);
  assert.equal(options.checkCurrentTarget(),false);
});

import {createExtensionScheduler} from '../.runtime-ts/src/extensions/scheduler.js';

test('SDK pilot requires scheduler opt-in and rechecks queued owner reminders',async t=>{
  const {manager,options}=await setup(t,true);
  const pilot='session-counter';
  await copyFile(new URL('../resources/docs/guides/plugin-development/sdk/session-counter.mjs',import.meta.url),
    path.join(options.extensionsDir,pilot+'.mjs'));
  await manager.reload();
  const scheduler={enabled:true,allowedExtensions:[pilot]};
  const cfg={ownerQQ:'10001',extensions:{scheduler}};
  const sent=[];
  const clock=createExtensionScheduler({
    extensionManager:manager,getCfg:()=>cfg,getSocialV2:()=>({paused:false}),
    isOwnerQqSessionKey:key=>key==='qq:private:'+cfg.ownerQQ,
    allowed:()=>true,isSessionAllowedInCurrentMode:()=>true,hasKnownTokenFragment:()=>false,
    nowFn:()=>new Date(2026,1,1,9,0).getTime(),
    sendToQQ:async(key,text,opts)=>{sent.push({key,text,opts});return true;},
  });
  t.after(()=>clock.stop());
  assert.equal(await clock.runTick(),0);
  assert.equal((await manager.updateConfig(pilot,{remind:true})).ok,true);
  scheduler.allowedExtensions=[];
  assert.equal(await clock.runTick(),0);
  scheduler.allowedExtensions=[pilot];
  assert.equal(await clock.runTick(),1);
  assert.equal(sent.length,1);
  const {key,opts}=sent[0];
  assert.equal(key,'qq:private:10001');
  assert.match(opts.segments[0].data.text,/计数/);
  assert.equal(opts.checkCurrentTarget(),true);
  cfg.ownerQQ='10002';
  assert.equal(opts.checkCurrentTarget(),false);
  cfg.ownerQQ='10001';
  scheduler.enabled=false;
  assert.equal(opts.checkCurrentTarget(),false);
  scheduler.enabled=true;
  assert.equal(opts.checkCurrentTarget(),true);
  assert.equal(manager.setEnabled(pilot,false).ok,true);
  assert.equal(opts.checkCurrentTarget(),false);
  assert.equal(await clock.runTick(),0);
  assert.equal(sent.length,1);
});

import {createPluginModel} from '../.runtime-ts/src/v5/plugin-model.js';

test('auxiliary requests fail closed without credentials fallback or invented usage',async()=>{
  const calls=[],bills=[];
  let current={...cfg,enabled:false};
  const model=createPluginModel(()=>current,(...args)=>bills.push(args),async(url,options)=>{
    calls.push([url,options]);
    return Response.json({choices:[{message:{content:'missing usage'}}]});
  });
  const invoke=()=>model(id,'hello',new AbortController().signal);
  await assert.rejects(invoke,/aux disabled/);
  current={...cfg,openaiBaseUrl:'http://provider.invalid/v1'};
  await assert.rejects(invoke,/invalid endpoint/);
  assert.equal(calls.length,0);
  current=cfg;
  await assert.rejects(invoke,/missing usage/);
  assert.equal(calls.length,1);
  const body=JSON.parse(calls[0][1].body);
  assert.equal(body.max_tokens,256);
  assert.deepEqual(body.messages,[{role:'user',content:'hello'}]);
  assert.equal(body.tools,undefined);
  assert.deepEqual(bills,[]);
});

test('agent calls cannot grant access and admin grants persist across a host restart',async t=>{
  const {manager,options}=await setup(t,false);
  const route=createExtensionsAndStickersRoutes({extensionManager:manager,ROOT:manager.stateDir,cfg:{}});
  for(const headers of [{'x-agent-call':'1'},{'x-agent-token':'fixture'}]){
    let status;
    await route({method:'POST',headers},{},new URL('http://localhost/api/extensions/access'),{
      readBody:()=>assert.fail('must reject before reading request'),
      sendJson:(_,code)=>{status=code},
    });
    assert.equal(status,403);
  }
  assert.deepEqual(manager.list().find(x=>x.id===id).granted,[]);
  assert.equal((await extensionHostControls(manager).setHostAccess(id,['storage'])).ok,true);
  assert.equal((await manager.runCommand(command,ctx)).reply,'1');
  await manager.close();
  const next=createExtensionManager(options);
  try {
    await next.init();
    assert.deepEqual(next.list().find(x=>x.id===id).granted,['storage']);
    assert.equal((await next.runCommand(command,ctx)).reply,'2');
  } finally { await next.close(); }
});
