// Compare self-contained command handlers from the tag with the shipped modules.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const pin='8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
const workflows={
  'ops-ping-doctor':ping,
  'extensions/_example-ping.example.mjs':ping,
  'overview-quick-notes':async p=>{
    const results=[];
    for(const [sessionKey,args] of [['a','first'],['b','other'],['a','second'],['a','third'],['a','list'],['a','清空'],['b','查看']])
      results.push(await p.commands['/memo']({sessionKey,args,config:{maxNotes:2}}));
    assert.doesNotMatch(results[4].reply,/first|other/);
    assert.match(results[6].reply,/other/);
    return [...results,await p.actions.summary.run({config:{maxNotes:2}})];
  },
  'persona-fortune':async p=>{
    const rows=[];
    for (const tone of ['lively','tsundere']) {
      const input={sessionKey:'test',userId:'123',config:{tone}};
      const a=await p.commands['/fortune'](input);
      assert.deepEqual(a,await p.commands['/今日运势'](input));
      rows.push(a);
    }
    return rows;
  },
  'live-keyword-watch':async p=>{
    const rows=[];
    for(const text of ['','unmatched','cat','CAT','中文','Cat-2','cat3','中文2','中文3']){
      const a=await p.hooks.onMessage({sessionKey:'test',text,config:{keywords:'Cat，中文',maxRecords:5}});
      assert.equal(a.block,false);
      rows.push(a);
    }
    const hits=await p.actions.inspect.run();
    assert.equal(hits.totalBuffered,5);
    return [...rows,hits,await p.commands['/watchhits']()];
  },
};
async function ping(p) {
  const rows=[];
  for(const showSession of [true,false]) {
    const result=await p.commands['/ping']({sessionKey:'fixture-only',config:{prefix:'abc',showSession}});
    assert.equal(result.reply.includes('fixture-only'),showSession);
    rows.push(result);
  }
  return rows;
}
for(const [id,workflow] of Object.entries(workflows))test(id+' stateful replay', async t=>{
  t.mock.timers.enable({apis:['Date'],now:1767225600000});
  const file=id.endsWith('.mjs')?id:'market-catalog/src/'+id+'/index.mjs';
  const src=execFileSync('git',['-C','../agyhakimipara','show',pin+':'+file]);
  const old=(await import('data:text/javascript;base64,'+src.toString('base64'))).default;
  const next=(await import(pathToFileURL(resolve('.runtime-ts',file)).href)).default;
  assert.deepEqual(await workflow(next),await workflow(old));
});
