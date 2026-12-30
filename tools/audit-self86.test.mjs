import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

async function fixture(t) {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'self-facts86-'));
  let memory;
  t.after(async () => {
    memory?.close();
    await rm(stateDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const host = {
    account: '1', role: 'A', seen: [],
    open(options = {}) {
      memory?.close();
      memory = createSqliteMemoryEngine({ stateDir, ...options });
      return memory;
    },
    live() {
      return host.open({
        getSelfAccount: () => host.account,
        getRoleName: scope => { host.seen.push(scope); return host.role; },
      });
    },
  };
  return host;
}

const reply = (mem, scope, text) => mem.recordEvent({ scope, userId: '42', text, isSelf: true });
const prompt = (mem, scope) => mem.buildPromptInjection({
  scope, speakerId: '42', query: '你平时喜欢吃什么呀？',
});

test('#334 historical global rows are inspectable, preserved and never inherited by a bound persona', async t => {
  const host = await fixture(t);
  const old = host.open();
  reply(old, 'private:42', '我平时最爱吃三文鱼刺身啦！');
  const before = old.listSelfFacts({ scope: 'global' });
  assert.equal(before.length, 1);
  const mem = host.live();
  assert.deepEqual(mem.listSelfFacts({ scope: 'global' }), before);
  for (const scope of ['qq:private:42', 'qq:group:42', 'global', 'desktop:pet', 'wechat:private:42']) {
    assert.doesNotMatch(prompt(mem, scope), /三文鱼刺身/);
    assert.deepEqual(mem.listSelfFacts({ scope, forPrompt: true }), []);
  }
  reply(mem, 'qq:group:42', '我最讨厌吃三文鱼刺身了！');
  const [newFact] = mem.listSelfFacts({ scope: 'group:42' });
  assert.equal(newFact.category, 'dislike');
  assert.equal(newFact.was_value, '');
  assert.deepEqual(host.live().listSelfFacts({ scope: 'global' }), before);
});

test('#334 role and account switches, platforms, scopes and restart isolate actual prompts', async t => {
  const h = await fixture(t);
  const mem = h.live();
  reply(mem, 'group:42', '我平时最爱吃三文鱼刺身啦！');
  assert.ok(h.seen.includes('qq:group:42'));
  assert.match(prompt(mem, 'qq:group:42'), /三文鱼刺身/);
  for (const scope of ['qq:private:42', 'qq:group:43', 'wechat:group:42', 'ext:bot~telegram:1:group:42']) {
    assert.doesNotMatch(prompt(mem, scope), /三文鱼刺身/);
    assert.deepEqual(mem.listSelfFacts({ scope }), []);
  }
  h.role = 'B';
  assert.doesNotMatch(prompt(mem, 'qq:group:42'), /三文鱼刺身/);
  reply(mem, 'qq:group:42', '我平时最爱吃红烧茄子啦！');
  assert.match(prompt(mem, 'qq:group:42'), /红烧茄子/);
  h.account = '2';
  assert.deepEqual(mem.listSelfFacts({ scope: 'qq:group:42' }), []);
  h.account = '1';
  h.role = 'A';
  const after = h.live();
  assert.match(prompt(after, 'group:42'), /三文鱼刺身/);
  assert.doesNotMatch(prompt(after, 'group:42'), /红烧茄子/);
  assert.deepEqual(after.listSelfFacts({ scope: 'global' }), []);
});

test('#334 missing provenance cannot create global or implicit fallback statements', async t => {
  const h = await fixture(t);
  const mem = h.live();
  const scope = 'qq:private:42';
  const text = '我平时最爱吃三文鱼刺身啦！';
  for (const [role, account] of [['', '1'], ['A', ''], [' ', ' ']]) {
    h.role = role;
    h.account = account;
    reply(mem, scope, text);
    assert.equal(mem.recordSelfFactsFromReply(text, { scope }).added, 0);
    assert.deepEqual(mem.listSelfFacts({ scope }), []);
  }
  h.role = 'A';
  h.account = '1';
  for (const unknown of ['42', '', 'global', 'self:v1:["qq:private:42","1","A"]']) {
    assert.equal(mem.recordSelfFactsFromReply(text, { scope: unknown }).added, 0);
  }
  assert.deepEqual(mem.listSelfFacts({ scope }), []);
  assert.deepEqual(mem.listSelfFacts({ scope: 'global' }), []);
});

test('#334 opposing statements still preserve same-role correction history', async t => {
  const h = await fixture(t);
  const mem = h.live();
  const scope = 'qq:private:42';
  reply(mem, scope, '我其实挺喜欢香菜的。');
  reply(mem, scope, '呕，我最讨厌吃香菜了！');
  const rows = mem.listSelfFacts({ scope, category: 'dislike' });
  assert.equal(rows.length, 1);
  assert.match(rows[0].was_value, /喜欢香菜/);
  const old = h.open();
  assert.deepEqual(old.listSelfFacts({ scope }), []);
  assert.deepEqual(old.listSelfFacts({ scope: rows[0].scope }), []);
});
