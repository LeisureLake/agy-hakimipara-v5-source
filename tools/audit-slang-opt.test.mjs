import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RUNTIME = 'D:/codex/wt-slang-opt/.runtime-ts';
const mod = (rel) => pathToFileURL(path.join(RUNTIME, rel)).href;

const {
  lookupBuiltinPublicSlang,
  isCohesiveSlangTerm,
  countDistinctSlangSpeakers,
  precheckResearchCandidates,
} = await import(mod('src/v5/slang-precheck.js'));

test('slang-precheck: 内置公共梗 0-Token 本地秒解，跳过大模型研究', () => {
  assert.ok(lookupBuiltinPublicSlang('YYDS')?.meaning.includes('永远的神'));
  assert.ok(lookupBuiltinPublicSlang('红温')?.usage.includes('禁用'));
  assert.equal(lookupBuiltinPublicSlang('本群神秘专属暗号'), null);

  const e1 = { id: '1', content: '电子榨菜', meaning: '', usage: '', status: 'candidate', count: 2, lastInferenceCount: 0, evidence: [{ sender: '甲', text: '下饭电子榨菜' }] };
  const e2 = { id: '2', content: '本群暗号', meaning: '', usage: '', status: 'candidate', count: 2, lastInferenceCount: 0, evidence: [{ sender: '甲', text: '本群暗号' }, { sender: '乙', text: '确实本群暗号' }] };
  const res = precheckResearchCandidates([e1, e2], { autoConfirm: false });
  assert.equal(res.resolvedLocally.length, 1);
  assert.equal(res.resolvedLocally[0].id, '1');
  assert.ok(e1.meaning.includes('下饭'));
  assert.equal(e1.status, 'candidate'); // 未开 autoConfirm 保持待审核
  assert.equal(res.toResearch.length, 1);
  assert.equal(res.toResearch[0].id, '2');
});

test('slang-precheck: 词形凝聚度过滤半截碎词、纯数字与单字符复读', () => {
  assert.equal(isCohesiveSlangTerm('啊'), false);
  assert.equal(isCohesiveSlangTerm('12345'), false);
  assert.equal(isCohesiveSlangTerm('哈哈哈'), false);
  assert.equal(isCohesiveSlangTerm('好的了'), false);
  assert.equal(isCohesiveSlangTerm('本群暗号'), true);
  assert.equal(isCohesiveSlangTerm('寄了'), true); // 公共梗白名单豁免
});

test('slang-precheck: 跨发言人数门槛拦截单人低频刷屏，放行多人共鸣与高频复现', () => {
  const soloLow = { id: 's1', content: '单人怪词', meaning: '', count: 2, evidence: [{ sender: '甲', text: '单人怪词' }, { sender: '甲', text: '又说单人怪词' }] };
  const multiPeer = { id: 's2', content: '群友热词', meaning: '', count: 2, evidence: [{ sender: '甲', text: '群友热词' }, { sender: '乙', text: '哈哈群友热词' }] };
  const soloHigh = { id: 's3', content: '高频口癖', meaning: '', count: 4, evidence: [{ sender: '甲', text: '高频口癖' }] };
  const legacyNoSender = { id: 's4', content: '旧证据词', meaning: '', count: 2, evidence: [{ text: '旧证据词' }] };

  assert.equal(countDistinctSlangSpeakers(soloLow), 1);
  assert.equal(countDistinctSlangSpeakers(multiPeer), 2);
  assert.equal(countDistinctSlangSpeakers(legacyNoSender), null);

  const res = precheckResearchCandidates([soloLow, multiPeer, soloHigh, legacyNoSender]);
  assert.deepEqual(res.filteredOut.map((e) => e.id), ['s1']);
  assert.deepEqual(res.toResearch.map((e) => e.id), ['s2', 's3', 's4']);
});
