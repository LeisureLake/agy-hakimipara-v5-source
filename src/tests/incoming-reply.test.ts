import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDirectReply } from '../core/bridge/v5-incoming-reply.js';
import type { Conversation } from '../core/bridge/v5-incoming-contracts.js';

for (const result of ['throw', 'null', 'failed', 'success']) {
  test('direct reply delivery: ' + result, async () => {
    const events: unknown[] = [];
    let seq = 7;
    const st = {} as Conversation;
    const prepare = createDirectReply({
      readThroughSeqV2: () => seq,
      sendToQQ: async (key, text, opts?: { ai?: boolean; forwardMode?: string }) => {
        events.push([key, text, opts]);
        await Promise.resolve();
        seq++;
        if (result === 'throw') throw Error('offline');
        return result === 'null' ? null : { message_id: 1 };
      },
      lastSendSucceeded: () => result !== 'failed',
      recordSentMessagesV2: (key, texts) => {
        events.push([key, texts]);
      },
      acknowledgeMessagesV2: (state, n) => {
        assert.equal(state, st);
        events.push(n);
      },
      saveSocialV2State: (opts) => {
        events.push(opts);
      },
    });
    const reply = prepare('g', st);
    seq++;
    const ok = result === 'success';
    assert.equal(await reply.send('hello', ok ? 'force' : undefined), ok);
    assert.deepEqual(events, [
      ['g', 'hello', ok ? { ai: false, forwardMode: 'force' } : { ai: false }],
      ...(ok ? [['g', ['hello']], 7, { key: 'g' }] : []),
    ]);
  });
}

import { tryVideo } from '../core/bridge/v5-incoming-commands.js';

for (const failure of ['transport', 'save', 'activity', 'caption']) {
  test('video command isolates ' + failure + ' failure', async () => {
    const calls: string[] = [];
    const fail = (stage: string) => {
      calls.push(stage);
      if (failure === stage) throw new Error(stage);
    };
    const prepareDirectReply = createDirectReply({
      readThroughSeqV2: () => 1,
      sendToQQ: async () => {
        fail('error reply');
        return { message_id: 1 };
      },
      lastSendSucceeded: () => true,
      recordSentMessagesV2: () => fail('record'),
      acknowledgeMessagesV2: () => fail('ack'),
      saveSocialV2State: () => fail('save'),
    });
    const ports: Parameters<typeof tryVideo>[0] = {
      prepareDirectReply,
      ROOT: '.',
      STATE_DIR: '.',
      publicVideoResolver: undefined,
      socialVideoFetchFn: null,
      socialVideoLookupFn: null,
      getWhaleWechatAdapter: () => ({
        isTransportReady: () => true,
        enqueueFileSend: async () => fail('transport'),
        enqueueAsyncTextMessage: () => fail('caption'),
      }),
      sendExtractedVideoV2: async () => fail('transport'),
      appendActivity: () => fail('activity'),
    };
    const plainContent = '.提取视频 https://example.org/test.mp4';
    const input = {
      plainContent,
      textContent: plainContent,
      cfg: {},
      replySegIds: [],
      quotedMetaList: [],
      st: {},
      key: 'g',
      ticket: { recalled: false },
      event: {},
      incomingChannel: failure === 'caption' ? 'wechat' : 'qq',
    } as unknown as Parameters<typeof tryVideo>[1];
    const run = tryVideo(ports, input, async () => ({ platform: 'test', filePath: 'test.mp4' }));
    if (failure === 'transport') {
      assert.equal(await run, true);
      assert.deepEqual(calls, ['transport', 'error reply', 'record', 'ack', 'save']);
    } else {
      await assert.rejects(run, new RegExp(failure));
      const order = ['transport', 'record', 'ack', 'save', 'activity', 'caption'];
      assert.deepEqual(calls, order.slice(0, order.indexOf(failure) + 1));
    }
  });
}


