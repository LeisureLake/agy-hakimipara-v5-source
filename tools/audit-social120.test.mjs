import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { runtimeResources } from '../.runtime-ts/src/bridge/v5-resource-scope.js';
import { createBiliPollRuntime } from '../.runtime-ts/src/bridge/bili-poll-runtime.js';

const inbox = () => ({
  dms: [{talkerMid:'12', text:'first'}, {talkerMid:'12',text:'second'}, {talkerMid:'34',text:'another'}],
  mentions: [{mid:'56',kind:'at',content:'test',bvid:'BV100',oid:'2',parent:'3'}],
});
function fixture(t) {
  const cfg={bilibili:{enabled:true,ownerMid:'12',allowMids:['34'],allowSendDm:true,pollIntervalSec:20}};
  const state={commentTargets:new Map(),timer:null,lastRoamCheckAt:0};
  const calls=[];
  const ports={getCfg:()=>cfg,biliRuntime:state,log(){},appendActivity(){},
    biliClient:{async pollNewEvents(){return inbox();}},
    async dispatchBiliWakePrompt(...args){calls.push(args);},
    async triggerBiliRoamShare(){calls.push(['roam']);}};
  const system=createBiliPollRuntime(ports);
  t.after(()=>{if(state.timer)clearInterval(state.timer)});
  return {ports,state,cfg,calls,...system};
}

test('config loader consumes normalized social settings without importing live client entry points',async t=>{
  const unexpected=[];
  const hook=registerHooks({resolve(spec,ctx,next){
    if(ctx.parentURL?.includes('/bridge/config-and-token-guard.') && /\/(bili-client|qzone-client|douyin-watch)\.js$/.test(spec)) unexpected.push(spec);
    return next(spec,ctx);
  }});
  t.after(()=>hook.deregister());
  await import('../.runtime-ts/src/bridge/config-and-token-guard.js');
  assert.deepEqual(unexpected,[]);
  const {normalizeQzoneConfig:normalize,DEFAULT_QZONE_CONFIG:defaults}=await import('../.runtime-ts/src/qzone-client.js');
  for(const raw of [undefined,null]) assert.deepEqual(normalize(raw),normalize(defaults));
});

test('Bilibili cold paths load no inbox; DM fanout keeps original order and reply rights',async t=>{
  const imports=[];
  const hook=registerHooks({resolve(spec,ctx,next){
    if(spec.endsWith('v5-bili-inbox.js')) imports.push(spec);
    return next(spec,ctx);
  }});
  t.after(()=>hook.deregister());
  const f=fixture(t);
  const original=structuredClone(f.cfg);
  f.cfg.bilibili.enabled=false;
  f.scheduleBiliWatch();
  assert.equal(f.state.timer,null);
  assert.equal(imports.length,0);
  f.cfg.bilibili.enabled=true;
  f.ports.biliClient.pollNewEvents=async()=>({dms:[],mentions:[]});
  await f.runBiliPollTickImpl();
  assert.equal(imports.length,0);
  f.ports.biliClient.pollNewEvents=async()=>inbox();
  await f.runBiliPollTickImpl();
  assert.ok(imports.length);
  assert.deepEqual(f.calls.map(([id])=>id),['bili-dm:12','bili-dm:34','bili-inbox:56']);
  assert.match(f.calls[0][1],/first[\s\S]*second/);
  assert.deepEqual(f.calls[0][2],{incomingDmMid:'12'});
  assert.equal(f.calls[2][2],undefined);
  assert.equal(f.state.commentTargets.size,1);
  assert.deepEqual(f.cfg,original);
});

for (const phase of ['poll','cache','delivery']) {
  test('Bilibili disable and re-enable invalidates work already waiting at '+phase,async t=>{
    const f=fixture(t);
    const gate=Promise.withResolvers();
    const entered=Promise.withResolvers();
    const pause=async()=>{entered.resolve();await gate.promise};
    f.ports.biliClient.pollNewEvents=async()=>{if(phase==='poll')await pause();return inbox()};
    f.ports.biliClient.cacheDmPictures=async()=>{if(phase==='cache')await pause()};
    const dispatch=f.ports.dispatchBiliWakePrompt;
    f.ports.dispatchBiliWakePrompt=async(...args)=>{await dispatch(...args);if(phase==='delivery')await pause()};
    const runtime=createBiliPollRuntime(f.ports);
    const pending=runtime.runBiliPollTickImpl();
    await entered.promise;
    f.cfg.bilibili.enabled=false;
    runtime.scheduleBiliWatch();
    f.cfg.bilibili.enabled=true;
    runtime.scheduleBiliWatch(()=>{});
    gate.resolve();
    await pending;
    assert.equal(f.state.busy,false);
    assert.equal(f.state.commentTargets.size,0);
    assert.deepEqual(f.calls.map(([id])=>id),phase==='delivery'?['bili-dm:12']:[]);
    f.calls.length=0;
    await runtime.runBiliPollTickImpl();
    assert.equal(f.calls.length,3);
  });
}

test('Bilibili shutdown releases interval and invalidates poll before a late result',async t=>{
  const f=fixture(t);
  const gate=Promise.withResolvers();
  f.ports.biliClient.pollNewEvents=()=>gate.promise;
  let pending;
  f.scheduleBiliWatch(()=>{pending=f.runBiliPollTickImpl()});
  assert.ok(f.state.timer);
  runtimeResources().stopTimers();
  gate.resolve(inbox());
  await pending;
  assert.equal(f.state.timer,null);
  assert.equal(f.state.running,false);
  assert.deepEqual(f.calls,[]);
});
