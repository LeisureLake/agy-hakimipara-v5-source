import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { collectWakeHistory } from '../.runtime-ts/src/bridge/v5-wake-context.js';

const question = { seq: 1, userId: '80001', plain: '群里刚刚发生什么了？' };
const follow = { seq: 2, userId: '80001', text: '说来听听' };
function history(unread, { triggerSeq = 0, legacy = false, owner = true, enabled = true, provider = false } = {}) {
  const key = 'qq:private:80001';
  const st = { unread, recentMessages: [] };
  const conversations = new Map([[key, st]]);
  for (const [id, plain] of [['12345', '春日绘画'], ['23456', '山间徒步'], ['34567', '未授权标记']]) {
    conversations.set('qq:group:' + id, {
      recentMessages: [{ userId: '80001', sender: '甲', time: Date.now(), plain, isSelf: false }],
    });
  }
  let checks = 0;
  const services = {
    cfg: { ownerQQ: '80001', socialV2: { context: { privateReadGroupMemory: enabled } } },
    socialV2: { conversations }, canonicalV2Key: k => k,
    allowed: (_, id) => { checks++; return String(id) !== '34567'; },
    isOwnerPrivateSessionKey: k => owner && k === key, isOwnerQqSessionKey: k => owner && k === key,
    formatMemoryV2: () => '', sharedMemory: { buildPromptInjection: () => '' },
  };
  const turn = { key, st, triggerSeq, directSeq: triggerSeq || null, compactHistory: true,
    useDiet: true, onDemandActive: true, contextQuery: '说来听听', providerActive: provider, reason: 'private' };
  return { ...collectWakeHistory(services, turn, legacy), checks };
}

test('#378 explicit question survives a same-speaker follow-up with either trigger anchor', () => {
  for (const triggerSeq of [0, 1, 2]) {
    const r = history([question, follow], { triggerSeq, legacy: true });
    assert.equal(r.crossExplicit, true);
    assert.match(r.crossGroupLine, /春日绘画/);
    assert.match(r.crossGroupLine, /山间徒步/);
    assert.doesNotMatch(r.crossGroupLine, /未授权标记/);
  }
  assert.equal(history([{ ...question, plain: '群最近发生了什么' }]).crossExplicit, true);
});

test('#378 no intent reuse across unrelated turns, speakers, recall or missing triggers', () => {
  for (const rows of [
    [question, { ...follow, userId: '80002' }],
    [question, { ...follow, text: '换个话题' }],
    [question, { ...follow, text: '不用查群了' }],
    [{ ...question, recalled: true }, follow], [{ ...question, isSelf: true }, follow],
    [question, { ...follow, userId: '80002' }, { ...follow, seq: 3 }],
    [{ ...question, plain: '群最近很安静' }],
  ]) assert.equal(history(rows).crossExplicit, false);
  assert.equal(history([question], { triggerSeq: 99 }).crossExplicit, false);
  assert.equal(history([{ ...question, plain: '你好' }, { ...question, seq: 2, userId: '80002' }],
    { triggerSeq: 1 }).crossExplicit, false);
  assert.equal(history([question], { owner: false }).crossExplicit, false);
});

test('#378 default bridge never scans groups, explicit intent cannot override disabled sharing or provider isolation', () => {
  for (const opts of [{}, { legacy: true, enabled: false }, { legacy: true, provider: true }]) {
    const result = history([question, follow], opts);
    assert.equal(result.checks, 0);
    assert.equal(result.crossGroupLine, '');
  }
});

test('#378 upgrade assistant explains old switch, per-group authorization and explicit private query', async () => {
  const page = await readFile(new URL('../resources/public/partials/08-access-ops-market.html', import.meta.url), 'utf8');
  assert.match(page, /privateReadGroupMemory.*主人私聊总控.*逐群授权.*QQ 私聊.*查项目群最近十条/);
});
