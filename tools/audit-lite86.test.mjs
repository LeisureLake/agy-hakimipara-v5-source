import assert from 'node:assert/strict';
import test from 'node:test';
import { activateBridgeMode, allowsBackground, stopBridgeMode, runtimeModeStatus, suspendedByMode } from '../.runtime-ts/src/v5/lite-runtime-mode.js';
import { handleRuntimeMode } from '../.runtime-ts/src/v5/admin-restart.js';
import { startBridgeTransportLaunchers } from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import { startQzoneScheduler } from '../.runtime-ts/src/bridge/v5-companion-qzone.js';
import { createBiliPollRuntime } from '../.runtime-ts/src/bridge/bili-poll-runtime.js';
import { createChatBots } from '../.runtime-ts/src/chat-bots.js';
import { createExtensionManager } from '../.runtime-ts/src/extensions-loader.js';
import { startSlowQueue } from '../.runtime-ts/src/bridge/v5-companion-jobs.js';
import { createProactiveSelection } from '../.runtime-ts/src/bridge/v5-scheduler-proactive.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('default is full, invalid mode cannot enable Lite', () => {
 assert.equal(allowsBackground(),true);
 assert.equal(suspendedByMode('/api/pet/open'),false);
 for(const value of ['true',1,null,undefined,{}]) assert.equal(runtimeModeStatus(value).saved,false);
});
test('admin switch is validated, writes just one field, and awaits a new boot', async () => {
 const config={consolePort:43210,onebot:{mode:'ws-reverse'},wechat:{enabled:true},unknown:{x:1}};
 let disk=structuredClone(config), out, status;
 const request=(liteRuntime,headers={},method='POST')=>handleRuntimeMode({
   req:{method,headers}, ROOT:'.',readBody:async()=>({liteRuntime}),
   atomicWriteJson:(_,v)=>{disk=v},readConfigObject:()=>structuredClone(disk),
   sendJson:(data,code)=>{out=data;status=code??200},
 });
 await request(true,{'x-agent-call':'1'});assert.equal(status,403);
 await request('false');assert.equal(status,400);
 assert.deepEqual(disk,config);
 await request(true);assert.equal(status,200);assert.equal(out.pending,true);
 assert.deepEqual(disk,{...config,liteRuntime:true});
 await request(null,{},'GET');assert.equal(out.active,false);assert.equal(out.saved,true);
 await request(false);assert.equal(out.pending,false);
 assert.deepEqual(disk,{...config,liteRuntime:false});
 await handleRuntimeMode({req:{method:'POST',headers:{}},ROOT:'.',readBody:async()=>({liteRuntime:true}),
   readConfigObject:()=>{throw Error('damaged')},atomicWriteJson:()=>assert.fail('must preserve damaged config'),
   sendJson:(data,code)=>{out=data;status=code}});
 assert.equal(status,500);assert.equal(out.ok,false);
});
test('Lite gates launchers, polling, bot reload, extension reinit and late restarts',async t=>{
 const owner = createProactiveSelection({cfg:{socialV2:{proactive:{ownerPrivateEnabled:true}}},
   checkOwnerChat:()=>true},()=>assert.fail('unexpected owner timer'));
 assert.equal(owner.proactiveTargetEnabled('qq:private:1234'),true);
 activateBridgeMode(true);
 assert.equal(owner.proactiveTargetEnabled('qq:private:1234'),false);
 const queue=startSlowQueue({},{});assert.equal(queue.slowQueueTimer,null);
 assert.equal(await queue.drainSlowRuntimeQueue(),0);
 for(const route of ['/api/pet/open','/api/wechat/action','/api/wechat/whale/launcher/action','/api/generic/v1/message'])
   assert.equal(suspendedByMode(route),true,route);
 assert.equal(suspendedByMode('/api/system/lite-runtime'),false);
 const calls=[];
 const launch=id=>({start:async()=>{calls.push(id)}});
 const cfg={onebotLauncher:{enabled:true,executablePath:'dummy'},onebot:{mode:'ws'},wechat:{enabled:true,autoStart:true,whaleWebhook:{enabled:true,managedLauncher:{autoStart:true}}}};
 startBridgeTransportLaunchers({cfg,bot:{connect:async()=>{calls.push('qq')}},onebotLauncher:launch('onebot'),wechatLauncher:launch('wechat'),whaleWechatAdapter:{launcher:launch('whale')},log:()=>{}});
 assert.deepEqual(calls,['onebot','qq']);
 const biliRuntime={};const bili=createBiliPollRuntime({biliRuntime,getCfg:()=>({bilibili:{enabled:true,roamEnabled:true}})});
 bili.scheduleBiliWatch(()=>calls.push('bili'));
 assert.equal(biliRuntime.running,false);
 const q=startQzoneScheduler({getCfg:()=>{throw Error('poller ran')},log:()=>{}},async()=>{},async()=>{});
 q.syncQzoneAutoScheduler();q.stopQzoneAutoScheduler();
 const bots=createChatBots({archive:{clear:()=>calls.push('cleared')}});
 bots.apply('telegram',{enabled:true}); bots.close();
 assert.deepEqual(calls,['onebot','qq']);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lite86-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const manager=createExtensionManager({extensionsDir:path.join(dir,'extensions'),stateDir:dir});
 try {await manager.init();await manager.reload();manager.startWatch();assert.equal(fs.existsSync(path.join(dir,'extensions')),false)}
 finally {manager.close()}
 assert.equal(runtimeModeStatus(false).pending,true);
 stopBridgeMode();assert.equal(allowsBackground(),false);
 assert.throws(()=>activateBridgeMode(false));
});
