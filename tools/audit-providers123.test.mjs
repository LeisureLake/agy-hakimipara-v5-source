import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

const credentials={openaiApiKey:'mock-openai-only',geminiApiKey:'mock-gemini-only'};
const reply=()=>Response.json({
  choices:[{message:{role:'assistant',content:'done'},finish_reason:'stop'}],
  candidates:[{content:{role:'model',parts:[{text:'done'}]},finishReason:'STOP'}],
});

test('configuration stays cold; a probe and a cancelled first turn load only their selected adapters',async t=>{
  const loaded=new Set();
  const turnState={};
  const hooks=registerHooks({load(url,context,next){
    const file=url.split('/').pop();
    if(/^external-(?:chat-tools|tool-catalog|gemini|openai)\.js$/.test(file))loaded.add(file);
    if(file==='external-openai.js')void turnState.cancelClientLs?.();
    return next(url,context);
  }});
  t.after(()=>hooks.deregister());
  const api=await import('../.runtime-ts/src/external-chat-backend.js');
  assert.equal(api.normalizeExternalApiConfig(credentials).geminiApiKey,credentials.geminiApiKey);
  assert.equal(api.isExternalChatBackendMode('client-ls'),false);
  assert.equal((await api.testExternalChatConnectivity({},'gemini-api')).ok,false);
  assert.deepEqual([...loaded],[]);
  const fetches=[];
  const fetchImpl=async(url,init)=>{fetches.push(JSON.stringify([url,init.headers,init.body]));return reply()};
  const probe=await api.testExternalChatConnectivity(credentials,'gemini-api',{fetchImpl});
  assert.equal(probe.ok,true,probe.error);
  assert.equal(fetches.length,1);
  assert.ok(loaded.has('external-gemini.js'));
  assert.ok(!loaded.has('external-openai.js'));
  assert.doesNotMatch(fetches[0],/mock-openai-only/);
  const result=await api.executeExternalChatTurn({turnState,provider:'openai-compat',extCfg:credentials,
    promptText:'hello',sessionKey:'group:1',fetchImpl});
  assert.equal(turnState.aborted,true);
  assert.equal(result.response,'');
  assert.equal(fetches.length,1);
});

test('simultaneous providers stay isolated and a cancelled call does not poison the next turn',async()=>{
  const {executeExternalChatTurn}=await import('../.runtime-ts/src/external-chat-backend.js');
  const run=async(provider,key,other)=>{
    const requests=[];
    const result=await executeExternalChatTurn({provider,extCfg:credentials,enableBuiltinTools:false,
      promptText:'private-'+provider,sessionKey:'private:'+provider,
      fetchImpl:async(url,init)=>{requests.push(JSON.stringify([url,init.headers,init.body]));return reply()}});
    assert.equal(requests.length,1);
    assert.ok(requests[0].includes(key));
    assert.ok(!requests[0].includes(other));
    assert.ok(requests[0].includes('private-'+provider));
    assert.equal(result.response,'done');
    assert.equal(result.timings.backend,provider);
    return result.conversationId;
  };
  const [a,b]=await Promise.all([
    run('openai-compat',credentials.openaiApiKey,credentials.geminiApiKey),
    run('gemini-api',credentials.geminiApiKey,credentials.openaiApiKey),
  ]);
  assert.match(a,/^ext-openai-/);
  assert.match(b,/^ext-gemini-/);
});
