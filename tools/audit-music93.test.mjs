import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceAndMusicRuntime} from '../.runtime-ts/src/bridge/voice-and-music-runtime.js';

function fixture(guard = () => {}, delivered = true) {
  const sent = [], state = {sendTimes: [], wakeConfig: {}};
  const noop = () => {};
  const runtime = createVoiceAndMusicRuntime({
    sleep: async () => {}, randInt: () => 0, getCfg: () => ({}), getState: () => ({}), getSocialV2State: () => state,
    getMusicClient: () => ({resolveSongForShare: async platform => ({
      platform, songId: '123', title: 'Test', artists: 'Demo', shareUrl: 'https://example.invalid/song'
    })}),
    captureSendGuard: () => guard,
    getBotForKey: () => ({call: async (_, data) => {
      sent.push(data.message[0].data.type);
      return {message_id: 10};
    }}),
    sendChainFor: async () => {}, rememberSendChain: noop,
    rememberSelfSentMessageId: noop, recordSentMessagesV2: noop,
    sendMessagesV2: async (key, messages) => {
      sent.push([key, ...messages]);
      return delivered ? Object.assign(messages, {messageIds:[11]}) : [];
    },
    log: noop, appendActivity: noop, saveSocialV2State: noop, scheduleReplyCheckV2: noop
  });
  return {send: runtime.shareMusicCardV2, sent, state};
}

test('QQ Music defaults to one readable link, including private and group chats', async () => {
  for (const key of ['qq:group:12345','qq:private:45678']) {
    const {send,sent} = fixture();
    const result = await send(key, 'qq');
    assert.equal(result.deliveryMode, 'link');
    assert.equal(result.messageId, 11);
    assert.deepEqual(sent, [[key,'🎵 《Test》 - Demo\nhttps://example.invalid/song']]);
  }
});

test('explicit QQ card, NetEase default and forced link remain distinct', async () => {
  const {send,sent} = fixture(), key = 'qq:group:12345';
  await send(key,'qq',{format:'card'});
  await send(key,'netease');
  await send(key,'netease',{format:'link'});
  assert.deepEqual(sent, ['qq','163',[key,'🎵 《Test》 - Demo\nhttps://example.invalid/song']]);
});

test('expired send permission or suppressed link never reports a successful share', async () => {
  const denied = fixture(() => { throw Error('cancelled'); });
  await assert.rejects(denied.send('qq:private:12345','qq'),/cancelled/);
  assert.deepEqual(denied.sent, []);
  const empty = fixture(() => {},false);
  await assert.rejects(empty.send('qq:private:12345','qq'),/未发出/);
  assert.deepEqual(empty.state.sendTimes, []);
});
