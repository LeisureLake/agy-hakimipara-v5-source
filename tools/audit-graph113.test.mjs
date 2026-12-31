import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

async function fixture(t, age, importance, extra = '') {
  const stateDir = await mkdtemp(join(tmpdir(), 'cards113-'));
  const mem = createSqliteMemoryEngine({ stateDir, log() {} });
  t.after(async () => {
    mem.close();
    await rm(stateDir, {recursive:true, force:true});
  });
  const scope = 'group:8301', nowMs = Date.now();
  mem.addFact({scope, ownerUid:'7001', category:'旅行', factKey:'海边旅行',
    content:'海边旅行最喜欢在春天去山海小镇看紫色风车' + extra, importance,
    nowMs:nowMs-age*86400000});
  return (opts={}) => mem.buildPromptInjection({scope, speakerId:'7001',
    query:'海边旅行最喜欢在哪里看风景', nowMs, maxChars:1200,
    suppressRecentRepeats:false, ...opts});
}

for (const [age, importance, pattern] of [[45,3,/模糊印象/],[70,2,/残影/]]) {
  test('graph cards respect degraded memory at day '+age, async t => {
    const prompt=await fixture(t,age,importance);
    const text=prompt();
    assert.match(text,pattern);
    assert.doesNotMatch(text,/紫色风车|图谱提炼/);
  });
}

test('only confirmed visible cards cool down', async t => {
  const prompt=await fixture(t,2,4,'沿着海岸线散步'.repeat(24));
  const clipped=prompt({maxChars:150});
  assert.doesNotMatch(clipped,/图谱提炼/);
  const delivery={};
  const visible=prompt({delivery});
  assert.match(visible,/图谱提炼/);
  assert.match(prompt({delivery:{}}),/图谱提炼/);
  delivery.confirmMemory(visible);
  assert.doesNotMatch(prompt(),/图谱提炼/);
});
