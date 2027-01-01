import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createConsoleAdminTransportsAndRolesRoutes } from '../.runtime-ts/src/routes/console-admin-transports-and-roles.js';
import { normalizeWechatConfig } from '../.runtime-ts/src/v5/wechat-config.js';

const secret='synthetic-token-do-not-echo';
function fixture() {
  const ROOT=os.tmpdir();
  const calls=[],writes=[];
  let running=false;
  const ctx={
    ROOT, boundBridgePort:4123, normalizeWechatConfig,
    cfg:{consolePort:3120,wechat:{enabled:false,watch:'existing',whaleWebhook:{inboundToken:secret}}},
    readConfigObject:()=>({untouched:1}),
    atomicWriteJson:(file,value)=>{
      assert.equal(file,path.join(ROOT,'config.json'));
      writes.push(structuredClone(value));
      calls.push('write');
    },
    wechatHealthSnapshot:()=>({connected:running}),
    whaleWechatAdapter:{getStatus:({consolePort})=>({consolePort})},
    wechatLauncher:{
      start:async options=>{calls.push(['start',options]);running=true;},
      restart:async()=>{calls.push('restart');running=true;},
      stop:async()=>{calls.push('stop');running=false;},
      clearLogs:()=>{calls.push('clear');return {removed:2};},
      getStatus:()=>({running}),getLogs:n=>['limit='+n],
    },
  };
  const route=createConsoleAdminTransportsAndRolesRoutes(ctx);
  async function command(action,{headers={},includeContacts=false}={}) {
    let reply;
    const url=new URL('http://localhost/api/wechat/action');
    if(includeContacts)url.searchParams.set('includeContacts','1');
    const handled=await route({method:'POST',headers},{},url,{
      readBody:async()=>{calls.push('read');return {action};},
      sendJson:(body,status=200,meta)=>{reply={body,status,meta};},
    });
    assert.equal(handled,true);
    assert.ok(reply);
    assert.ok(!JSON.stringify(reply).includes(secret));
    return reply;
  }
  return {ctx,calls,writes,command};
}

test('136 WeChat admin rejects agent calls and missing launchers before reading action bodies',async()=>{
  const {ctx,command,calls,writes}=fixture();
  for(const headers of [{'x-agent-token':'synthetic'},{'x-agent-call':''}])
    assert.equal((await command('start',{headers})).status,403);
  ctx.wechatLauncher=null;
  assert.equal((await command('restart')).status,503);
  assert.deepEqual([calls,writes],[[],[]]);
});

test('136 WeChat manual start commits once before launching, masks webhook and preserves settings on stop',async()=>{
  const {ctx,command,calls,writes}=fixture();
  const {body,status}=await command(' start ');
  assert.equal(status,200);
  assert.deepEqual(calls,['read','write',['start',{manual:true}]]);
  assert.equal(writes[0].untouched,1);
  assert.equal(writes[0].wechat.whaleWebhook.inboundToken,secret);
  assert.equal(ctx.cfg.wechat.enabled,true);
  assert.equal(body.config.watch,'existing');
  assert.equal(body.config.whaleWebhook.hasInboundToken,true);
  assert.equal('inboundToken' in body.config.whaleWebhook,false);
  assert.deepEqual(body.whale,{consolePort:4123});
  assert.deepEqual(body.logs,['limit=120']);
  assert.equal(body.health.connected,true);
  assert.equal((await command('restart')).body.status.running,true);
  assert.equal((await command('clear_logs')).body.removed,2);
  assert.equal((await command('stop')).body.status.running,false);
  assert.equal((await command('erase')).status,400);
  assert.equal(writes.length,1);
  assert.deepEqual(calls.slice(3),['read','restart','read','clear','read','stop','read']);
  assert.equal(ctx.cfg.wechat.enabled,true);
});

test('136 WeChat write failure leaves disabled state; retry commits before restart',async()=>{
  const {ctx,command,calls,writes}=fixture();
  const writer=ctx.atomicWriteJson;
  ctx.atomicWriteJson=()=>{throw Error('disk full');};
  const failed=await command('restart');
  assert.equal(failed.status,400);
  assert.equal(failed.meta.safeError,true);
  assert.equal(ctx.cfg.wechat.enabled,false);
  assert.deepEqual(calls,['read']);
  ctx.atomicWriteJson=writer;
  assert.equal((await command('restart')).body.status.running,true);
  assert.equal(writes.length,1);
  assert.deepEqual(calls,['read','read','write','restart']);
  ctx.wechatLauncher.stop=async()=>{throw Error('synthetic stop failed');};
  const stop=await command('stop');
  assert.equal(stop.status,400);
  assert.equal(stop.meta.safeError,true);
  assert.equal(ctx.cfg.wechat.enabled,true);
});

test('136 WeChat lists contacts on demand and respects paused scopes, owner identity and deny rules',async t=>{
  const {ctx,command}=fixture();
  const entries={
    'p:a':{id:77,name:'same name'},'p:b':{id:78,name:'same name'},'g:c':{id:77,name:'group'},
    'p:d':{id:79,name:'微信支付'},'p:e':{id:77,name:'duplicate'},'p:f':{id:-4,name:'bad'},
  };
  ctx.STATE_DIR=await fs.mkdtemp(path.join(os.tmpdir(),'synthetic-wx136-'));
  const file=path.join(ctx.STATE_DIR,'wechat-id-map.json');
  await fs.writeFile(file,JSON.stringify({entries}));
  t.after(async()=>{await fs.unlink(file);await fs.rmdir(ctx.STATE_DIR);});
  let resolved=0;
  ctx.resolveOwnerWechatUid=rows=>{assert.deepEqual(rows,entries);resolved++;return '77';};
  ctx.allowed=(kind,id,cfg,channel,snapshot)=>{
    assert.equal(cfg,ctx.cfg);
    assert.equal(channel,'wechat');
    assert.deepEqual(snapshot,{ownerWechatUid:'77'});
    return kind==='private'&&id==='78';
  };
  const wx={groups:false,contacts:false};
  ctx.getContactsCacheControls=()=>({paused:{wechat:wx}});
  const read=async()=> (await command('clear_logs',{includeContacts:true})).body.discoveredChats;
  assert.deepEqual((await command('clear_logs')).body.discoveredChats,[]);
  assert.equal(resolved,0);
  const chats=await read();
  assert.deepEqual(chats.map(row=>[row.sessionKey,row.isOwner,row.whitelisted]),[
    ['wechat:group:77',false,false],['wechat:private:77',true,false],['wechat:private:78',false,true],
  ]);
  wx.contacts=true;
  assert.deepEqual((await read()).map(row=>row.sessionKey),['wechat:group:77']);
  wx.groups=true;
  assert.deepEqual(await read(),[]);
  assert.equal(resolved,2);
});
