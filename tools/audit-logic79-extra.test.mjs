import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCliStream} from '../.runtime-ts/src/v5/agy-cli-stream.js';
import {willRotateOnNextTurn} from '../.runtime-ts/src/v5/agy-client-sessions.js';
import {decodeTexBuffer, encodeRgbaToPng} from '../.runtime-ts/src/v5/wallpaper-texture-codec.js';
import {isEventPeerMatched} from '../.runtime-ts/src/v5/onebot-requests.js';

function streamFixture() {
  const live = [], events = [], saved = [], clock = {}, turnState = {};
  const stream = {stepTextByIndex: new Map(), cliThinkingChars: 0};
  const ctx = {session: {activeTurn: turnState}, turnState, stream, job: {clock}, turnModel: 'offline'};
  const host = {
    _saveState() { saved.push(ctx.session.conversationId); },
    _emitLive(event) { live.push(event); },
    _emitSessionEvent(id, name, event) { events.push({name, event}); },
  };
  const {handleNdjsonLine: line} = createCliStream.call(host, ctx);
  const send = data => line(JSON.stringify(data));
  const step = update => send({event: 'step_update', step_update: update});
  return {live, events, saved, clock, turnState, stream, line, send, step};
}

test('CLI keeps partial text per step, ignores malformed frames and suppresses late text', () => {
  const {live, events, saved, clock, turnState, stream, line, send, step} = streamFixture();
  for (const input of [' ', 'noise', '{unfinished']) line(input);
  send({event:'init', init:{conversation_id:' local ', model:'fixture'}});
  assert.deepEqual(saved, ['local']);
  assert.equal(clock.model, 'fixture');
  step({step_index:1, thinking_delta:'abc'});
  assert.equal(stream.cliThinkingChars, 3);
  step({step_index:1, text_delta:'甲'});
  assert.equal(stream.cliThinkingChars, 0);
  step({step_index:2, text_delta:'乙'});
  step({step_index:1, text_delta:'丙'});
  turnState.aborted = true;
  step({step_index:1, text_delta:'ignored'});
  assert.deepEqual(events.map(x => x.event.fullText), ['甲','乙','甲丙']);
  assert.deepEqual(live.map(x => x.type), ['init','thinking_delta','text_delta','text_delta','text_delta']);
});

test('CLI final-only frames timestamp successful nonempty responses once', () => {
  const {clock, send, saved} = streamFixture();
  const finish = (status, response) => send({event:'result', result:{status,response,conversation_id:'local'}});
  finish('ERROR','failed');
  finish('SUCCESS',' ');
  assert.equal(clock.textAt, undefined);
  finish('success','ok');
  assert.ok(clock.textAt > 0);
  clock.textAt = 42;
  finish('SUCCESS','ok');
  assert.equal(clock.textAt, 42);
  assert.deepEqual(saved, ['local']);
});

test('group warm grace never overrides hard limit, running guard, or idle reset', () => {
  const now = 10_000_000;
  const session = {conversationId:'offline', lastPromptTokens:60000, convTurns:40, lastCacheRatio:0.9, lastTurnEndedAt:now};
  const host = {
    _hasCustomSpawn:true, _sessions:new Map([['local',session]]), _resolveSessionKey:() => 'qq:group:1234',
    contextGuard: {enabled:true, maxContextTokens:80000, maxTurnsPerConv:40, warmGroupGrace:true, idleResetMinutes:30, idleMinTokens:10000},
  };
  const check = () => willRotateOnNextTurn.call(host,'local',now);
  assert.equal(check().willRotate,false);
  session.lastCacheRatio = 0;
  assert.match(check().reason,/连续对话/);
  session.lastCacheRatio = 0.9;
  session.lastPromptTokens = 80000;
  assert.match(check().reason,/80.0k/);
  session.running = true;
  assert.equal(check().willRotate,false);
  Object.assign(session,{running:false,lastPromptTokens:60000,convTurns:2,lastTurnEndedAt:now-30*60000});
  assert.match(check().reason,/空闲/);
});

function texture(format, bytes) {
  const ints = (...values) => {
    const buf = Buffer.alloc(values.length*4);
    values.forEach((v,i) => buf.writeInt32LE(v,4*i));
    return buf;
  };
  return Buffer.concat([
    Buffer.from('TEXV0005\0TEXI0001\0'), ints(format,0,2,1,2,1,0),
    Buffer.from('TEXB0001\0'), ints(1,1,2,1,bytes.length), Buffer.from(bytes),
  ]);
}

test('TEX preserves grayscale and alpha; embedded PNG bypasses raw format decoding', () => {
  const rgba = Buffer.from([20,20,20,0, 90,90,90,255]);
  const decoded = decodeTexBuffer(texture(8,[20,0,90,255]));
  assert.deepEqual(decoded.rgba,rgba);
  assert.equal(decoded.opaqueRatio,0.5);
  assert.deepEqual(decodeTexBuffer(texture(9,[20,90])).rgba,Buffer.from([20,20,20,255,90,90,90,255]));
  const png = encodeRgbaToPng(rgba,2,1);
  const encoded = decodeTexBuffer(texture(0,png));
  assert.equal(encoded.kind,'encoded');
  assert.deepEqual(encoded.buffer,png);
  assert.deepEqual(decoded.materialize(),png);
  assert.throws(() => decodeTexBuffer(texture(8,[20])),/Short RG88/);
  assert.throws(() => decodeTexBuffer(texture(0,[20])),/Short RGBA8888/);
  assert.throws(() => decodeTexBuffer(texture(99,[20])),/Unsupported TEX/);
});

test('OneBot offline split event and action peers require consistent identities', () => {
  const api = {peerId:'local-api',verifiedSelfId:'100',conn:{readyState:1}};
  const event = {peerId:'local-event',role:'event',selfId:'100',conn:{readyState:1}};
  const host = {isConnected:true,mode:'ws-reverse',_reverseClients:[api,event],_getActiveActionPeer:()=>api};
  const matches = (id='100') => isEventPeerMatched.call(host,event,{self_id:id});
  assert.equal(matches(),true);
  assert.equal(matches('101'),false);
  event.verifiedSelfId = '101';
  assert.equal(matches(),false);
  event.verifiedSelfId = '100';
  api.verifiedSelfId = '101';
  assert.equal(matches(),false);
  api.verifiedSelfId = '100';
  event.conn.readyState = 3;
  assert.equal(matches(),false);
});
