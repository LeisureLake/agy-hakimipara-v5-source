import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { WeChatOneBotBridge } from '../.runtime-ts/sidecars/wechat-bridge/bridge.mjs';

const oldFile = path.resolve('compat/sidecars/wechat-bridge/bridge.mjs');
const bytes = fs.readFileSync(oldFile);
const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
assert.equal(hash, 'f99bce0860ba33ec9caede077e1fab6784ef91fa', 'v4.9.10 WeChat bridge');
const { WeChatOneBotBridge: Original } = await import(pathToFileURL(oldFile).href);
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const image = file => ({ type: 'image', data: { file } });
const caption = { type: 'text', data: { text: '图文示例' } };

function fixture(t, Bridge = WeChatOneBotBridge, withDirectory = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wechat-caption-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'export');
  fs.mkdirSync(dir);
  const calls = [], logs = [];
  const driver = {
    seedKnownChats: () => [['offline', '离线群', true]],
    async sendMessage(name, text, images) {
      calls.push({ name, text, images: images.map(file => fs.readFileSync(file)) });
      return { message_id: 71 };
    },
  };
  const bridge = new Bridge({
    stateDir: root, driver, wsUrl: 'ws://localhost/unused',
    plainImageDir: withDirectory ? dir : '', log: line => logs.push(line),
  });
  // Do not start the bridge or open a socket.
  const group_id = bridge.idMap.listGroups()[0].group_id;
  const send = message => bridge.handleAction({ action: 'send_group_msg', params: { group_id, message } });
  return { dir, send, calls, logs, driver };
}

test('missing file preserves CQ and segment captions as in v4.9.10, with redacted warnings', async t => {
  const original = fixture(t, Original);
  const current = fixture(t);
  const missing = path.join(current.dir, 'not-for-logs.png');
  for (const message of [[caption, image(missing)], '图文示例[CQ:image,file=' + missing + ']']) {
    assert.deepEqual(await current.send(message), await original.send(message));
  }
  assert.deepEqual(current.calls, original.calls);
  assert.equal(current.calls.length, 2);
  assert.equal(current.logs.filter(line => /跳过 1 张.*文字已提交/.test(line)).length, 2);
  assert.doesNotMatch(current.logs.join(''), /not-for-logs|图文示例/);
});

test('malformed images skip only the bad attachment, and no caption means rejection', async t => {
  const { dir, send, calls, logs } = fixture(t);
  fs.writeFileSync(path.join(dir, 'broken.png'), 'not an image');
  await assert.rejects(send([image('broken.png')]), /无文字/);
  await assert.rejects(send('  [CQ:image,file=base64://YQ==]'), /无文字/);
  assert.equal(calls.length, 0);
  await send([caption, image('base64://YQ=='), image('broken.png'), image('base64://' + png.toString('base64'))]);
  assert.deepEqual(calls, [{ name: '离线群', text: '图文示例', images: [png] }]);
  assert.match(logs.join(''), /跳过 2 张/);
});

test('directory boundaries, links and file size are hard failures even with a caption', async t => {
  const { dir, send, calls } = fixture(t);
  const outside = path.resolve(dir, '..', 'outside.png');
  fs.writeFileSync(outside, png);
  fs.linkSync(outside, path.join(dir, 'alias.png'));
  for (const file of [outside, '../outside.png', 'alias.png', 'file://other-host/file.jpg']) {
    await assert.rejects(send([caption, image(file)]), /未获授权/);
  }
  const big = path.join(dir, 'large.png');
  fs.writeFileSync(big, png);
  fs.truncateSync(big, 16 * 1024 * 1024 + 1);
  await assert.rejects(send([caption, image(big)]), /过大/);
  assert.equal(calls.length, 0);
});

test('inline payloads one byte over the limit fail even when base64 length matches the limit', async t => {
  const { send, calls } = fixture(t);
  const payload = Buffer.alloc(16 * 1024 * 1024 + 1);
  png.copy(payload);
  await assert.rejects(send([caption, image('base64://' + payload.toString('base64'))]), /过大/);
  assert.equal(calls.length, 0);
});

test('aggregate limit counts direct file references, including when no export directory is set', async t => {
  const { dir, send, calls } = fixture(t, WeChatOneBotBridge, false);
  const file = path.join(dir, 'direct.png');
  fs.writeFileSync(file, png);
  fs.truncateSync(file, 8 * 1024 * 1024 + 1);
  await assert.rejects(send([caption, image(file), image(file)]), /总大小/);
  assert.equal(calls.length, 0);
});

test('driver failure propagates without claiming caption delivery', async t => {
  const { send, logs, driver } = fixture(t);
  driver.sendMessage = async () => { throw Error('offline'); };
  await assert.rejects(send([caption, image('missing.jpg')]), /offline/);
  assert.match(logs.join(''), /文字发送失败/);
  assert.doesNotMatch(logs.join(''), /已提交/);
});
