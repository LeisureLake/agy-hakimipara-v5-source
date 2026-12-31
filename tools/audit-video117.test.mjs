import test from 'node:test';
import assert from 'node:assert/strict';
import { tryVideo } from '../.runtime-ts/src/bridge/v5-incoming-commands.js';

function scenario(plainContent) {
  const calls = [];
  const input = {
    plainContent, textContent: plainContent, cfg: {}, event: {message_id: 37},
    key: 'group:100', ticket: {}, incomingChannel: 'qq', sender: 'sender',
    quotedMetaList: [], replySegIds: [], findLocalMsgByMessageIdEarly: () => null,
  };
  const runtime = {
    STATE_DIR: 'synthetic',
    prepareDirectReply: (key) => ({
      send: async text => calls.push(['reply', key, text]),
      commit: text => calls.push(['commit', key, text]),
    }),
    sendExtractedVideoV2: async (...args) => calls.push(['qq', ...args]),
    appendActivity: () => calls.push(['activity']),
  };
  const video = {platform: 'B站', title: '标题', filePath: 'synthetic.mp4'};
  const run = (extract = async () => video) => tryVideo(runtime, input, async url => {
    calls.push(['extract', url]);
    return extract();
  });
  return {input, runtime, video, calls, run};
}

test('direct video command keeps host gate, help and non-command behavior', async () => {
  const s = scenario('看看 https://b23.tv/abc');
  assert.equal(await s.run(), false);
  s.input.plainContent = '/提取视频';
  s.input.cfg = {socialV2:{tools:{sendExtractedVideo:false}}};
  assert.equal(await s.run(), false);
  assert.deepEqual(s.calls, []);
  s.input.cfg = {};
  s.input.textContent = '/提取视频';
  assert.equal(await s.run(), true);
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0][0], 'reply');
  assert.match(s.calls[0][2], /引用一条.*0-Token/);
});

test('video arguments take precedence over quoted metadata, history text, plain and current text', async () => {
  const urls = ['arg','meta','text','plain','current'].map(x => 'https://b23.tv/' + x);
  for (let i = 0; i < urls.length; i++) {
    const s = scenario('@猫 @助手 。解析视频 ' + (i === 0 ? urls[0] : ''));
    s.input.replySegIds = ['42'];
    s.input.quotedMetaList = [{text:i <= 1 ? urls[1] : ''}];
    s.input.findLocalMsgByMessageIdEarly = id => {
      assert.equal(id, '42');
      return {text:i <= 2 ? urls[2] : '', plain:i <= 3 ? urls[3] : ''};
    };
    s.input.textContent = urls[4];
    assert.equal(await s.run(), true);
    assert.deepEqual(s.calls[0], ['extract', urls[i]]);
    assert.deepEqual(s.calls[1], ['qq', 'group:100', 'synthetic.mp4', {
      ai:false, caption:'🎬 B站视频：标题', replyToMessageId:37,
    }]);
    assert.deepEqual(s.calls.map(x => x[0]), ['extract','qq','commit','activity']);
  }
});

test('WeChat upload sanitizes only the file name and queues a bounded caption after commit', async () => {
  const s = scenario('.提取视频 https://b23.tv/abc');
  s.input.incomingChannel = 'wechat';
  s.video.title = 'a:/b' + '长'.repeat(60);
  s.runtime.getWhaleWechatAdapter = () => ({
    isTransportReady: () => true,
    enqueueFileSend: async (...args) => s.calls.push(['file', ...args]),
    enqueueAsyncTextMessage: (...args) => s.calls.push(['caption', ...args]),
  });
  assert.equal(await s.run(), true);
  assert.deepEqual(s.calls.map(x => x[0]), ['extract','file','commit','activity','caption']);
  assert.deepEqual(s.calls[1], ['file','group:100','synthetic.mp4',{fileName:'a_b' + '长'.repeat(45) + '.mp4'}]);
  assert.deepEqual(s.calls[4], ['caption','group:100','🎬 B站视频：a:/b' + '长'.repeat(44)]);
});

test('recalled downloads stay silent, extraction errors bounded and post-send errors never reply twice', async () => {
  for (const failed of [true,false]) {
    const s = scenario('#搬视频 https://b23.tv/abc');
    assert.equal(await s.run(async () => {
      s.input.ticket.recalled = true;
      if (failed) throw new Error('offline');
      return s.video;
    }), true);
    assert.deepEqual(s.calls.map(x => x[0]), ['extract']);
  }
  const s = scenario('!扒视频 https://b23.tv/abc');
  assert.equal(await s.run(async () => { throw new Error('故'.repeat(128)); }), true);
  assert.deepEqual(s.calls[1], ['reply','group:100','⚠️ 视频提取失败：' + '故'.repeat(120)]);
  const sent = scenario('！转视频 https://b23.tv/abc');
  sent.runtime.prepareDirectReply = () => ({
    commit() { throw new Error('synthetic disk full'); },
    send() { assert.fail('message was already delivered'); },
  });
  await assert.rejects(sent.run(), /synthetic disk full/);
  assert.deepEqual(sent.calls.map(x => x[0]), ['extract','qq']);
});

test('video feature switch controls command precedence without reserving unrelated text',async()=>{
  const {videoPlugin}=await import('../.runtime-ts/src/v5/video-plugin.js');
  assert.equal(videoPlugin.enabled(),true);
  assert.equal(videoPlugin.enabled({sendExtractedVideo:false}),false);
  for(const token of ['.提取视频','/解析视频','！扒视频','。转视频','#搬视频']) assert.ok(videoPlugin.reserves(token));
  assert.equal(videoPlugin.reserves('视频不错'),false);
});
