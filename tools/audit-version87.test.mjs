import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {writeInstallMetadata} from '../.runtime-ts/scripts/install-local.mjs';
import {serveStatus} from '../.runtime-ts/src/bridge/v5-console-pages.js';
test('D8 offline installation refreshes timestamp and tracks the beta channel even without .git',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'metadata87-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'.install-meta.json');
 await fs.writeFile(file,'{"installedAt":"old"}');
 const start=Date.now();
 writeInstallMetadata(root);
 const result=JSON.parse(await fs.readFile(file,'utf8'));
 assert.ok(Date.parse(result.installedAt)>=start);
 assert.equal(result.channel,'beta');assert.equal(result.branch,'beta');
 await fs.unlink(file);await fs.mkdir(file);
 assert.throws(()=>writeInstallMetadata(root));
});
test('D8 status exposes the same live asset fingerprint without extending agent status',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'status87-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 let response,reads=0;
 const input={req:{headers:{}},sendJson:r=>response=r,readRoleState:()=>({}),getDshReady:()=>true,
   getIsAgyBackend:()=>false,getApi:()=>({}),getClosedAgentPreset:()=>'', socialV2:{},
   onebotHealthSnapshot:()=>({}),wechatHealthSnapshot:()=>({}),probeFfmpegExecutable:()=>null,
   runtimeMetrics:{getSnapshot:()=>({})},silenceJudge:{getStats:()=>({})},getState:()=>({sessions:{}}),
   biliClient:{getStatus:async()=>({})},biliRuntime:{},STATE_DIR:path.join(dir,'state'),ROOT:dir,
   getConsoleAssetVer:()=>String(++reads),getLocalVersionInfo:()=>({}),readActivityTail:()=>[]};
 await serveStatus(input,{},'chat');assert.equal(response.consoleAssetVer,'1');assert.equal(response.uiAssetVer,'1');
 input.req.headers['x-agent-call']='1';
 await serveStatus(input,{},'chat');assert.equal(response.consoleAssetVer,undefined);assert.equal(reads,1);
});
