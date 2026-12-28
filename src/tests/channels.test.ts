import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as friend from '../core/friend-proactive.js';
const load = (root: string, name: string) =>
  import(pathToFileURL(resolve(root, 'src', name + '.js')).href);
test('friend wake settings retain QQ/WeChat scope, numeric defaults and limits', async () => {
  const old: typeof friend = await load('compat', 'friend-proactive');
  const cfg = {
    '12345': { remark: 'hello', checkIntervalMinMs: 300000, checkIntervalMaxMs: 1 },
    'wechat:private:12345': { probability: 2, enabled: false },
    'qq:group:12345': { enabled: true },
  };
  assert.deepEqual(friend.normalizeFriendProactiveConfigs(cfg), old.normalizeFriendProactiveConfigs(cfg));
  assert.equal(Object.keys(friend.normalizeFriendProactiveConfigs(cfg)).length, 2);
});
test('Bilibili comment, picture and QR outputs match on synthetic input', async () => {
  const comments = {
    top_replies: [
      { rpid: 1, content: { message: 'a', pictures: [{ img_src: '//i0.hdslb.com/a.jpg' }] } },
    ],
    replies: [
      { rpid: 1 },
      { rpid: 2, content: { message: 'b' }, replies: [{ rpid: 3, content: { message: 'c' } }] },
    ],
  };
  const [before, after] = await Promise.all(
    ['compat', '.runtime'].map((root) => load(root, 'bili-media')),
  );
  assert.deepEqual(after.selectComments(comments), before.selectComments(comments));
  const [old, qr] = await Promise.all(['compat', '.runtime'].map((root) => load(root, 'bili-qr')));
  for (const ec of ['L', 'M', 'Q', 'H'])
    assert.deepEqual(qr.renderQrPng('fixture-123', { ec }), old.renderQrPng('fixture-123', { ec }));
});
test('pet renderer utilities work as concatenated scripts', () => {
  const run = (root: string) =>
    runInNewContext(
      'const HAGEMI={};' +
        readFileSync(resolve(root, 'sidecars/pet/renderer/util.js'), 'utf8') +
        ';JSON.stringify([HAGEMI.MARGIN,HAGEMI.util.smooth(0,1,0.25),HAGEMI.util.gauss(1,2,3,4,5,6)])',
      {},
      { timeout: 1000 },
    );
  assert.equal(run('.runtime'), run('compat'));
});
test('priority command handler stops on the first handler that accepts an input', async () => {
  const { createPriorityCommands }: typeof import('../core/bridge/priority-commands.js') = await load(
    '.runtime',
    'bridge/priority-commands',
  );
  const calls: string[] = [];
  const handle = createPriorityCommands({
    remoteTaskRunner: {
      async tryHandleIncomingMessage() {
        calls.push('task');
        return { handled: false };
      },
    },
    joinRequestManager: {
      async tryHandleIncomingOwnerCommand() {
        calls.push('join');
        return { handled: true };
      },
    },
    handleAdminSlashCommand() {
      calls.push('admin');
      return false;
    },
  });
  const result = await handle({
    kind: 'group',
    id: 11,
    event: { user_id: 22, message: [] },
    cfg: {},
    prep: {
      key: 'qq:group:11',
      incomingChannel: 'qq',
      isOwner: false,
      plainContent: 'test',
      roleState: null,
    },
  });
  assert.equal(result, true);
  assert.deepEqual(calls, ['task', 'join']);
});
