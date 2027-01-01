import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {syncWhaleContactsBatch} from '../.runtime-ts/src/whale/parity-helpers.js';

test('delayed contacts from the previous account cannot overwrite the new mapping',()=>{
  const writes=[];
  const state={account:'current'};
  const options={runtimeState:state,body:{account:'previous',items:[{wxid:'test'}]},
    idStore:{upsert:row=>{writes.push(row);return {dirty:true}},counts:()=>({total:1})},
    flushPendingContactsSync:()=>writes.push('flush'),sanitizeDisplayName:s=>s};
  assert.equal(syncWhaleContactsBatch(options).ok,false);
  assert.deepEqual(writes,[]);
  assert.equal(state.lastContactsSyncAt,undefined);
  delete options.body.account;
  assert.equal(syncWhaleContactsBatch(options).ok,true);
  assert.equal(writes[0].accountId,'current');
});
test('switching away then back before a deferred market render runs it once',()=>{
  const js=readFileSync('.runtime-ts/public/views/router.js','utf8');
  const tasks=new Map();
  const src=js.slice(js.indexOf('function createPageLifecycle('),js.indexOf('const pageLifecycle ='));
  const page=runInNewContext(src+';createPageLifecycle()',{
    setTimeout(fn){tasks.set(fn,fn);return fn},clearTimeout(fn){tasks.delete(fn)}
  });
  const calls=[];
  page.deferMarket(()=>calls.push('stale'));
  page.cancel();
  page.deferMarket(()=>calls.push('new'));
  for(const fn of tasks.values())fn();
  assert.deepEqual(calls,['new']);
});
