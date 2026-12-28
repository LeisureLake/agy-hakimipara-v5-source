import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  at,
  normalizeMessage,
  parseCqCodeToSegments,
  record,
  reply,
  text,
} from '../core/v5/onebot-messages.js';
import { parsePlatformKey } from '../core/platform-key.js';

type Mapping = { id: number; name: string; sessionKey: string; is_group: boolean };
interface Directory {
  toNumeric(key: string, name: string, opts: { isGroup: boolean }): number;
  fromNumeric(id: number): Mapping | null;
}
type Delivery = { isGroup: boolean; chatKey: string };
type ActionFixture = {
  idMap: Directory;
  tempDir: string;
  msgSeq: number;
  driver: {
    sendMessage(
      name: string,
      content: string,
      images: string[],
      opts: Delivery,
    ): Promise<{ message_id?: number }>;
  };
};
interface Sidecar {
  WeChatIdMap: new (path: string) => Directory;
  WeChatOneBotBridge: {
    prototype: {
      handleAction(
        this: ActionFixture,
        req: { action: string; params: Record<string, unknown> },
      ): Promise<{ message_id: number }>;
    };
  };
  parseOneBotMessage(message: unknown, tempDir: string): { text: string; images: string[] };
}

async function sidecar(root: 'compat' | '.runtime'): Promise<Sidecar> {
  return import(pathToFileURL(resolve(root, 'sidecars/wechat-bridge/bridge.mjs')).href);
}

test('WeChat sidecar accepts 5.0 plain, CQ and structured OneBot text with identical mentions', async (t) => {
  const dir = mkdtempSync(resolve('.test-wechat-text-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const raw = '[CQ:at,qq=all]&#91;提醒&#93;一&amp;二';
  const messages = [raw, parseCqCodeToSegments(raw), normalizeMessage([at('all'), text('[提醒]一&二')])];
  for (const root of ['compat', '.runtime'] as const) {
    const api = await sidecar(root);
    for (const value of messages)
      assert.deepEqual(api.parseOneBotMessage(value, dir), { text: '@所有人 [提醒]一&二', images: [] });
    const voice = normalizeMessage([reply(98), text('语音转写：'), record('', { text: '再见' })]);
    assert.deepEqual(api.parseOneBotMessage(voice, dir), { text: '语音转写：再见', images: [] });
  }
});

test('4.9.10 WeChat directory reload preserves separate group and direct receipts with a mock driver', async (t) => {
  const dir = mkdtempSync(resolve('.test-wechat-delivery-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = resolve(dir, 'sample-id-map.json');
  const legacy = await sidecar('compat');
  const old = new legacy.WeChatIdMap(file);
  const groupId = old.toNumeric('demo', '测试群', { isGroup: true });
  const userId = old.toNumeric('demo', '测试好友', { isGroup: false });
  assert.notEqual(groupId, userId);
  const api = await sidecar('.runtime');
  const idMap = new api.WeChatIdMap(file);
  for (const id of [groupId, userId]) {
    const actual = idMap.fromNumeric(id);
    assert.ok(actual);
    assert.equal(actual.sessionKey, old.fromNumeric(id)?.sessionKey);
    const key = parsePlatformKey(actual.sessionKey);
    assert.equal(key?.platform, 'wechat');
    assert.equal(key?.kind, id === groupId ? 'group' : 'private');
    assert.equal(String(key?.id), String(id));
  }

  const deliveries: Array<[string, string, boolean]> = [];
  // Exercise only the request handler. The native driver, connection and temporary-file maintenance are never started.
  const fixture: ActionFixture = {
    idMap,
    tempDir: dir,
    msgSeq: 700,
    driver: {
      async sendMessage(name, content, images, opts) {
        assert.deepEqual(images, []);
        deliveries.push([name, content, opts.isGroup]);
        return opts.isGroup ? { message_id: 9123 } : {};
      },
    },
  };
  const dispatch = api.WeChatOneBotBridge.prototype.handleAction.bind(fixture);
  assert.deepEqual(
    await dispatch({
      action: 'send_group_msg',
      params: { group_id: groupId, message: normalizeMessage([at('all'), text('集合')]) },
    }),
    { message_id: 9123 },
  );
  assert.deepEqual(
    await dispatch({
      action: 'send_msg',
      params: { message_type: 'private', user_id: userId, message: text('收到') },
    }),
    { message_id: 701 },
  );
  assert.deepEqual(
    await dispatch({ action: 'send_private_msg', params: { user_id: userId, message: [] } }),
    { message_id: 702 },
  );
  await assert.rejects(
    dispatch({ action: 'send_private_msg', params: { user_id: 1, message: text('未映射') } }),
    /未找到数字 ID/,
  );
  fixture.driver.sendMessage = async () => {
    throw new Error('模拟驱动未发送');
  };
  await assert.rejects(
    dispatch({ action: 'send_private_msg', params: { user_id: userId, message: text('未投递') } }),
    /模拟驱动未发送/,
  );
  assert.equal(fixture.msgSeq, 702);
  assert.deepEqual(deliveries, [
    ['测试群', '@所有人 集合', true],
    ['测试好友', '收到', false],
  ]);
});
