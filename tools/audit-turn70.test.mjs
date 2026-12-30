import test from 'node:test';
import assert from 'node:assert/strict';
import { readCycle } from '../.runtime-ts/src/v5/client-turn-poll.js';
import { createTurnLifecycle } from '../.runtime-ts/src/v5/client-turn-lifecycle.js';
import { archiveWriter } from '../.runtime-ts/src/client-ls-maintenance.js';
import { finalizeTurn } from '../.runtime-ts/src/v5/client-turn-result.js';

function harness(t) {
  const ep = {address:'synthetic'}, key = t.name;
  const events = [], turnState = {}, timeline = {};
  const first = archiveWriter(async () => {events.push('archive');return {ok:true};});
  const replacement = archiveWriter(async () => ({ok:true}));
  const supersede = () => replacement.bind(ep,key);
  const lifecycle = createTurnLifecycle({
    archive:first, turnState, timeline, callClientLsRpc:async()=>events.push('cancel'),
  });
  lifecycle.bind(ep,key);
  lifecycle.submitted();
  const turn = {
    lifecycle, archive:first, turnState, timeline,
    session:{endpoint:ep,convId:key,rawTrajBaselineLen:0},
    output:{trajectoryReader:{scanned:0}},metrics:{},pendingToolBatch:[],
    onWaitingApproval:()=>events.push('approval'),
    consumeAvailableSteps:()=>events.push('entries'),
    streamInFlightThinkingFromTrajectory:()=>events.push('thinking'),
  };
  t.after(()=>{lifecycle.close();first.release();replacement.release();});
  return {turn, events, supersede};
}

for (const mode of ['replacement', 'cancel', 'abort']) {
  test('late parallel trajectory ignored after '+mode,async t=>{
    const {turn,events,supersede}=harness(t);
    const delayed=Promise.withResolvers();
    const cycle=readCycle({turn,shouldParallelProbeTraj:true,probe:{read:()=>delayed.promise}});
    if(mode==='replacement') supersede();
    else if(mode==='abort') turn.turnState.aborted=true;
    else await turn.turnState.cancelClientLs();
    turn.lifecycle.confirmed();
    delayed.resolve({trajectory:{steps:[{type:'CORTEX_STEP_TYPE_PLANNER_RESPONSE'}]}});
    assert.equal(await cycle,null);
    assert.deepEqual(events,mode==='cancel'?['cancel']:[]);
    assert.equal(turn.timeline.confirmedAt,undefined);
  });
}

test('cancellation in the transcript callback suppresses later streaming in the same sample',async t=>{
  const {turn,events}=harness(t);
  turn.consumeAvailableSteps=()=>{events.push('entries');turn.turnState.aborted=true;};
  const result=await readCycle({turn,shouldParallelProbeTraj:true,probe:{read:async()=>({trajectory:{steps:[{}]}})}});
  assert.equal(result,null);
  assert.deepEqual(events,['entries']);
});

test('fallback trajectory cannot re-enter an older turn',async t=>{
  const {turn,events,supersede}=harness(t);
  const result=await readCycle({turn,probe:{read:async()=>{
    supersede();
    return {trajectory:{steps:[{}]}};
  }}});
  assert.equal(result,null);
  assert.deepEqual(events,[]);
});

test('a superseded finalizer cannot publish a stale execution error or rearchive',async t=>{
  const {turn,events,supersede}=harness(t);
  turn.output.lastSystemError='stale error';
  const barrier=Promise.withResolvers();
  turn.session.pendingArchivePromise=barrier.promise;
  turn.session.deferMidTurnArchive=true;
  turn.perf={backgroundArchive:false};
  const result=finalizeTurn(turn);
  supersede();
  barrier.resolve({ok:false});
  await result;
  assert.deepEqual(events,[]);
});
