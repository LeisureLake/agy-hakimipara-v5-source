import test from 'node:test';
import assert from 'node:assert/strict';
import { PendingWakes, registerWake, captureWake, releaseWake } from '../.runtime-ts/src/v5/wake-ownership.js';
import { createPromptQueue } from '../.runtime-ts/src/bridge/qq-send-chain-and-prompt-queue.js';
import { createPetPollScope } from '../.runtime-ts/sidecars/pet/lib/monitor.mjs';

test('delayed failure, expiry and reset cannot release a new owner',()=>{
  const keys=new PendingWakes(['a']), log=[];
  const old=captureWake(keys,'a'), disarm=k=>log.push(k);
  const second=registerWake(keys,'a',()=>{});
  assert.equal(releaseWake(keys,'a',disarm,old),false);
  assert.equal(releaseWake(keys,'a',disarm,second),true);
  assert.equal(second(),false);
  const third=registerWake(keys,'a',()=>{});
  keys.clear();
  assert.equal(releaseWake(keys,'a',disarm,third),false);
  assert.deepEqual(log,['a']);
});

test('queued follow-up checks its registration again at dispatch',async()=>{
  const keys=new PendingWakes(), calls=[], gate=Promise.withResolvers();
  const queue=createPromptQueue({promptQueues:new Map(),pendingWakeKeys:keys,isSessionAllowedInCurrentMode:()=>true},async(_,text)=>{
    calls.push(text);
    if(text==='block') await gate.promise;
    return {ok:true};
  });
  const first=queue.deliverPrompt('a','block');
  const owns=registerWake(keys,'a',()=>{});
  const old=queue.deliverPrompt('a','old',{beforeDispatch:owns});
  const latest=registerWake(keys,'a',()=>{});
  const next=queue.deliverPrompt('a','next',{beforeDispatch:latest});
  gate.resolve();
  await first;
  assert.equal((await old).skipped,true);
  await next;
  assert.deepEqual(calls,['block','next']);
  assert.equal(latest(),true);
});

test('pet polling ignores old completions after replacement and sleep',()=>{
  const scope=createPetPollScope();
  const old=scope.begin('quota'), independent=scope.begin('stats'), next=scope.begin('quota');
  assert.deepEqual([old(),independent(),next()],[false,true,true]);
  scope.invalidate();
  const after=scope.begin('quota');
  assert.deepEqual([old(),independent(),next(),after()],[false,false,false,true]);
});
