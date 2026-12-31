import assert from 'node:assert/strict';
import test from 'node:test';
import {executeExternalChatTurn} from '../.runtime-ts/src/external-chat-backend.js';

for(const provider of ['openai-compat','gemini-api']){
  test(provider+' releases completed requests and ignores obsolete cancellation handles',async()=>{
    const turnState={aborted:false};
    const run=fetchImpl=>executeExternalChatTurn({turnState,provider,enableBuiltinTools:false,
      promptText:'test',sessionKey:'private:123',extCfg:{openaiApiKey:'mock',geminiApiKey:'mock'},fetchImpl});
    const response=()=>Response.json({choices:[{message:{role:'assistant',content:'done'},finish_reason:'stop'}],
      candidates:[{content:{parts:[{text:'done'}]},finishReason:'STOP'}]});
    let old;
    await run(async()=>{old=turnState.cancelClientLs;return response()});
    assert.equal(typeof old,'function');
    assert.equal(turnState.cancelClientLs,null);
    const result=await run(async()=>{
      await old();
      assert.equal(turnState.aborted,false);
      return response();
    });
    assert.equal(result.response,'done');
    const newer=async()=>{};
    await run(async()=>{turnState.cancelClientLs=newer;return response()});
    assert.equal(turnState.cancelClientLs,newer);
    await assert.rejects(run(async()=>Response.json({error:{message:'synthetic failure'}},{status:400})));
    assert.equal(turnState.cancelClientLs,null);
  });
}
