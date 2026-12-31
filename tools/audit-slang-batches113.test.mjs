import test from 'node:test';
import assert from 'node:assert/strict';
import {createSlangResearch} from '../.runtime-ts/src/bridge/v5-media-slang.js';

for (const [autoResearch, expected] of [[undefined,[3,3,1]],[false,[3,3,1]],[true,[6,1]]]) {
  test('slang research keeps scope and batch limits, autoResearch='+autoResearch, async () => {
    const pending = new Set(), batches = [];
    const run=createSlangResearch({
      cfg:{slang:{enabled:true,autoResearch}}, getDshReady:()=>true, slangResearchingIds:pending,
      ensureSlangLearnerSession:async scope=>scope, waitLearnerTurn:async()=> '[]',
      api:{sessions:{prompt:async({sessionId})=>{
        batches.push([sessionId,[...pending]]);
        return {result:{ok:true}};
      }}},log(){},saveSlangStore(){},
    });
    const input=Array.from({length:7},(_,i)=>({id:'item'+i,scope:'group:123',content:'合成词'+i,evidence:[]}));
    await run([...input,{id:'other',scope:'group:456',content:'隔离词',evidence:[]}]);
    assert.deepEqual(batches.map(([,ids])=>ids.length),[...expected,1]);
    assert.deepEqual(batches.flatMap(([,ids])=>ids),[...input.map(x=>x.id),'other']);
    assert.notEqual(batches[0][0],batches.at(-1)[0]);
    assert.equal(pending.size,0);
  });
}
