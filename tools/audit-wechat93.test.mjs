import assert from 'node:assert/strict';
import test from 'node:test';
import { createOneBotTransport } from '../.runtime-ts/src/v5/whale-onebot.js';
import { deliverModelReply } from '../.runtime-ts/src/v5/whale-reply.js';

function fakeBridge() {
  const jobs = [], history = [], seen = [];
  const target = { wxid: 'fake', numericId: 44 };
  const services = {
    idStore: { getByNumericId: id => id === 44 ? target : undefined },
    decodeOneBotImageFileRef(ref) {
      assert.equal(ref, 'base64://YWJj');
      return Buffer.from('abc');
    },
    enqueueStickerOrImageBuffer(job) {
      jobs.push(job);
      return { id: 'test-job' };
    },
    toPublicStickerJob: job => ({ id: job.id }),
    rememberMsgId: id => seen.push(id),
    recordConversationHistory: msg => history.push(msg.text),
    hasKnownTokenFragment: () => false,
    redactKnownTokensOnly: val => val,
    appendActivity() {}, log() {},
  };
  let committed = 0;
  const turn = {
    msgId: 'msg', sessionKey: 'wechat:private:44', activeChatRecord: target,
    wCfg: {}, commitReply() { committed++; }, maybeSettleTabletopSoup() {},
  };
  return { jobs, history, seen, target, services, turn, committed: () => committed };
}

test('微信虚拟 OneBot 支持显式表情、内嵌 URL、两种子类型，不丢队列', async () => {
  const { services, jobs, target } = fakeBridge();
  const api = createOneBotTransport(services);
  const file = 'base64://YWJj';
  await api.sendPrivateMessage(44, [{ type: 'sticker', data: { file } }]);
  await api.sendGroupMessage(44, [{ type: 'sticker', data: { url: file } }]);
  await api.sendPrivateMessage(44, [{ type: 'image', data: { file, sub_type: 1 } }]);
  await api.sendPrivateMessage(44, [{ type: 'image', data: { url: file, subType: '1' } }]);
  await api.sendPrivateMessage(44, [{ type: 'image', data: { file } }]);
  assert.deepEqual(jobs.map(job => job.hintId), ['sticker','sticker','sticker','sticker','image']);
  for (const job of jobs) {
    assert.equal(job.target, target);
    assert.equal(job.initialStatus, 'pending');
    assert.equal(job.buffer.toString(), 'abc');
  }
});

test('微信无效表情拒绝出具回执，不从 URL 读取文件或请求网络', async () => {
  const { services, jobs } = fakeBridge();
  services.decodeOneBotImageFileRef = () => assert.fail('不应读取');
  const api = createOneBotTransport(services);
  for (const data of [{}, {url:'file:///fake'}, {url:'https://example.invalid/fake'}]) {
    await assert.rejects(api.sendPrivateMessage(44, [{ type:'sticker', data }]), /图片引用/);
  }
  assert.equal(jobs.length, 0);
});

test('微信纯表情解析失败禁止伪造回复，混合消息保留文字', async () => {
  for (const resolve of [undefined, async () => null, async () => { throw Error('test'); }]) {
    const f = fakeBridge();
    f.services.resolveStickerBufferFn = resolve;
    const { payload } = await deliverModelReply(f.services, f.turn, '[表情包:test]');
    assert.equal(payload.action, 'ignore');
    assert.equal(payload.reason, 'sticker_unavailable');
    assert.equal(payload.reply, '');
    assert.equal(f.committed(), 0);
    assert.deepEqual(f.seen, ['msg']);
    assert.deepEqual(f.history, []);
    const mixed = await deliverModelReply(f.services, f.turn, '你好[表情包:test]');
    assert.equal(mixed.payload.reply, '你好');
    assert.deepEqual(f.history, ['你好']);
    assert.equal(f.committed(), 1);
    assert.equal(f.jobs.length, 0);
  }
});

test('微信有效纯表情按当前会话解析并且只入队一次', async () => {
  const f = fakeBridge();
  f.services.resolveStickerBufferFn = async (id, key) => {
    assert.equal(id, 'test');
    assert.equal(key, f.turn.sessionKey);
    return { id, buffer: Buffer.from('abc') };
  };
  const { payload } = await deliverModelReply(f.services, f.turn, '[表情包:test]');
  assert.equal(payload.stickerOnly, true);
  assert.deepEqual(payload.sticker, { id: 'test-job' });
  assert.equal(f.jobs.length, 1);
  assert.equal(f.jobs[0].target, f.target);
  assert.equal(f.committed(), 1);
});
