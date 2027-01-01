import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeliveryCursorManager } from '../.runtime-ts/src/bridge/delivery-cursors.js';

test('replayed receipt cannot advance a rebound session or expose its text in the activity log', async () => {
  const reverse = new Map([['id','group:1']]), writes=[], activity=[];
  const manager = createDeliveryCursorManager({
    stateDir: '.', reverse, readJsonSafe: (_, fallback) => fallback,
    atomicWriteJson: (_, data) => writes.push(data), isCurrentSession:(key,id)=>reverse.get(id)===key,
    mdToPlain:v=>v,getCurrentMode:()=>'chat',shouldBlockSilentReply:()=>false,
    isSilentMarker:()=>false, shouldAuditKey:()=>false, appendActivity:v=>activity.push(v),
    sendToQQ:async key=>{assert.equal(key,'group:1');reverse.set('id','group:2');return true;}
  });
  await manager.markTurnStarted('id','one',1);
  await manager.replayCompletedTurns('id',[
    {seq:1,type:'turn/start',data:{turn:'one'}},
    {seq:2,type:'assistant/message',data:{turn:'one',message:{content:[{type:'text',text:'old group'}]}}},
    {seq:3,type:'turn/end',data:{turn:'one',reason:{kind:'completed'}}}
  ]);
  assert.equal(manager.deliveryCursors.get('id').deliveredSeq,-1);
  assert.equal(writes.length,1);
  assert.deepEqual(activity,[]);
});
