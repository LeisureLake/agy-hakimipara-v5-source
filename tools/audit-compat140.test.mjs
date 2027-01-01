import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {createQzoneRoutes} from '../.runtime-ts/src/routes/qzone.js';

const view = name => readFile(new URL('../.runtime-ts/public/views/'+name+'.js',import.meta.url),'utf8');

test('#386 CLI status and save reflect local prerequisites without leaking a path or overwriting old opt-ins',async()=>{
  const cfg={agy:{backendMode:'agy-cli',binaryPath:process.execPath},qzone:{postAgent:true}};
  let saved;
  const ctx={ROOT:tmpdir(),cfg,readConfigObject:()=>structuredClone(cfg),atomicWriteJson:(_,file)=>{saved=file;},
    qzoneClient:{getStatusSnapshot:async()=>({cliMedia:true})}};
  const route=createQzoneRoutes(ctx);
  async function snapshot(post=false){
    let body;
    await route({method:post?'POST':'GET',headers:{}},{},new URL(post?'http://localhost/api/qzone/config':'http://localhost/api/qzone/status'),
      {sendJson:data=>{body=data;},readBody:async()=>({postAgent:true,cliMedia:true})});
    assert.equal(body.ok,true);
    assert.equal(body.cliOnly,true);
    assert.ok(!JSON.stringify(body).includes(JSON.stringify(cfg.agy.binaryPath)));
    return body.cliMedia;
  }
  assert.equal(await snapshot(),true);
  ctx.ROOT=process.execPath;
  assert.equal(await snapshot(),false);
  ctx.ROOT='';
  assert.equal(await snapshot(),false);
  ctx.ROOT=tmpdir();
  cfg.agy.binaryPath=tmpdir();
  assert.equal(await snapshot(),false);
  cfg.agy.binaryPath=process.execPath+'.absent-140';
  assert.equal(await snapshot(true),false);
  assert.equal(saved.qzone.postAgent,true);
  cfg.agy.binaryPath=process.execPath;
  assert.equal(await snapshot(true),true);
});

test('#386 old CLI settings can be revoked, with a distinct notice when support recovers',async()=>{
  const fields={qzCliOnlyNotice:{},qzPostAgent:{addEventListener(){},setAttribute(){}}};
  const render=runInNewContext(await view('social-v2-addons')+'\n;renderQzoneSnapshot',{
    document:{getElementById:id=>fields[id]??null},window:{},api:async()=>({ok:false})});
  const show=(cliMedia,postAgent)=>render({cliOnly:true,cliMedia,config:{postAgent}},{fillForm:true});
  show(false,true);
  assert.equal(fields.qzPostAgent.disabled,false);
  assert.match(fields.qzCliOnlyNotice.textContent,/不可用/);
  show(false,false);
  assert.equal(fields.qzPostAgent.disabled,true);
  show(true,false);
  assert.equal(fields.qzPostAgent.disabled,false);
  assert.match(fields.qzCliOnlyNotice.textContent,/image-generator/);
  assert.doesNotMatch(fields.qzCliOnlyNotice.textContent,/不可用/);
});

test('#383 upgrade prerequisite appears on both release channels',async()=>{
  const hint={};
  const dialog=runInNewContext(await view('v5-update-dialog')+'\n;new UpdateDialog()',{
    document:{getElementById:id=>id==='updChannelBranchHint'?hint:null},esc:s=>s});
  for (const betaEnabled of [false,true,false]){
    dialog.syncChannelUi({betaEnabled});
    assert.match(hint.innerHTML,/网页升级不会授予连接权限/);
    assert.match(hint.innerHTML,/CLI/);
    assert.ok(hint.innerHTML.includes(betaEnabled?'<code>beta</code>':'<code>main</code>'));
  }
});
