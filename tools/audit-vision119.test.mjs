import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createImageCache} from '../.runtime-ts/src/bridge/v5-snapshot-images.js';
import {createWakeInputs} from '../.runtime-ts/src/v5/qq-inputs.js';
import {isExternalChatBackendMode} from '../.runtime-ts/src/v5/external-config.js';
import {executeExternalChatTurn} from '../.runtime-ts/src/external-chat-backend.js';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const key = 'qq:group:119', provider = 'gemini-api', wakeReason = 'atMention';
const cfg = {agy: {backendMode:provider}, socialV2: {fastPath: {enabled:true}}};

for (const quoted of [true,false]) {
  test('#358 cold group '+(quoted?'quoted picture with @':'picture then same speaker short @')+' reaches Gemini inlineData', async t => {
    const dir = await mkdtemp(join(tmpdir(),'vision119-'));
    t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));
    // Match the post-intake shape. Quoted media belongs to the reply, not a new unread row.
    const image = {hasMedia:true,media:[{kind:'image',url:'https://offline.invalid/test.png'}]};
    const mention = {seq:2,messageId:'102',receivedAt:6000,userId:'41',plain:'@小猫'};
    const unread = quoted
      ? [{...mention,...image,quotedMessageId:'-101'}]
      : [{...image,seq:1,messageId:'101',userId:'41',receivedAt:1000,plain:'[图片]'},
         {...mention,plain:'@小猫 这个呢'}];
    const st = {unread,lastUnreadSeq:2,pendingWakeTriggerSeq:2};
    const messages = unread.map(({seq,messageId,plain})=>({seq,messageId,plain}));
    let downloads=0, snapshots=0;
    const cache = createImageCache({
      STATE_DIR:dir,
      findMessageMedia:(session,ref)=>session===key ? unread.find(row=>row.messageId===ref)?.media ?? [] : [],
      fetchMediaData:async()=>{
        downloads++;
        await delay(350); // longer than the old 250 ms cold image cutoff
        return [{mimeType:'image/png',data:png}];
      },
    });
    const inputs = createWakeInputs({
      cfg,deps:{},isActiveExternalBackend:()=>isExternalChatBackendMode(cfg.agy.backendMode),
      extractContextQueryV2:()=>unread.at(-1).plain,
      buildWakeSnapshotV2:()=>{snapshots++;return {key,messages};},
      preCacheWakeSnapshotImages:cache.preCacheWakeSnapshotImages,
    });
    const prepTicket={};
    if (quoted) inputs.prewarmWakeInputs(key,wakeReason,st,prepTicket);
    const early=inputs.takeWakeInputs(key,{triggerSeq:2,wakeReason,prepTicket},st,25600);
    const preCachedImages=await early.images.task;
    assert.equal(snapshots,1);
    assert.equal(downloads,1);
    assert.deepEqual(preCachedImages.map(row=>row.messageId),[quoted?'102':'101']);

    const bodies=[];
    await executeExternalChatTurn({
      provider,sessionKey:key,stateDir:dir,enableBuiltinTools:false,
      promptText:'【本次消息快照】\n'+JSON.stringify({key,messages,preCachedImages,readThroughSeq:2}),
      extCfg:{geminiApiKey:'offline',visionEnabled:true},
      fetchImpl:async(_url,request)=>{
        bodies.push(JSON.parse(request.body));
        return Response.json({candidates:[{content:{role:'model',parts:[{text:'<cat-reply seq="2">收到</cat-reply>'}]},finishReason:'STOP'}]});
      },
    });
    assert.equal(bodies.length,1);
    const user = bodies[0].contents.at(-1);
    assert.equal(user.role,'user');
    assert.deepEqual(user.parts.map(part=>part.inlineData).filter(Boolean),[{mimeType:'image/png',data:png}]);
  });
}

test('#358 later pictures cannot displace a quoted trigger or shorten the cold deadline', async()=>{
  const messages=[1,2,3].map(seq=>({seq,messageId:String(seq),userId:String(seq),receivedAt:seq*1000,
    plain:seq===1?'@小猫':'[图片]',quotedMessageId:seq===1?'-50':undefined,
    hasMedia:true,media:[{kind:'image',url:'https://example.invalid/'+seq}]}));
  const st={unread:messages,lastUnreadSeq:3};
  let budget;
  const inputs=createWakeInputs({cfg,deps:{},isActiveExternalBackend:()=>true,extractContextQueryV2:()=>'',
    buildWakeSnapshotV2:()=>({messages}),preCacheWakeSnapshotImages:async(_,snapshot,opts)=>{
      budget=opts.timeoutMs;
      return snapshot.messages.slice(-2).map(m=>m.messageId);
    }});
  const early=inputs.takeWakeInputs(key,{triggerSeq:1,wakeReason},st,25600);
  assert.ok((await early.images.task).includes('1'));
  assert.ok(budget>1500);
  assert.deepEqual(messages.map(m=>m.seq),[1,2,3]);
});
