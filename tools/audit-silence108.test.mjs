import assert from 'node:assert/strict';
import test from 'node:test';
import { createSilenceJudge, normalizeSilenceJudgeConfig } from '../.runtime-ts/src/silence-judge.js';

const legacy = { mode: 'active', threshold: 0.5, judgeDriver: 'llm-all' };
const persisted = value => JSON.parse(JSON.stringify(value));

test('legacy config, partial edits and stats do not introduce #376 fields', async () => {
  const judge = createSilenceJudge(legacy);
  for (const value of [normalizeSilenceJudgeConfig(legacy), judge.getConfig(), judge.updateConfig({})]) {
    assert.deepEqual(value, legacy);
    assert.deepEqual(persisted(value), legacy);
    assert.equal(value.llmStrictness, 'relaxed');
    assert.equal(value.llmCustomHint, '');
  }
  const defaults = createSilenceJudge().getConfig();
  assert.deepEqual(persisted(defaults), { mode:'shadow', threshold:0.45, judgeDriver:'hybrid' });
  let modelInput;
  await judge.evaluateAsync({key:'qq:group:123', text:'讨论一下', isDirect:false,
    llmJudge:async input => { modelInput = input; return {speak:true,confidence:1}; }});
  assert.equal(modelInput.llmStrictness,'relaxed');
  assert.equal(modelInput.llmCustomHint,'');
  judge.updateConfig({mode:'off'});
  judge.resetStats();
  const stats = judge.getStats();
  assert.equal(stats.mode,'off');
  for (const key of ['llmStrictness','llmCustomHint']) assert.equal(Object.hasOwn(stats,key),false);
});

test('explicit #376 values survive single-field edits, reload and reset to defaults', () => {
  for (const llmStrictness of ['relaxed','balanced','strict','ultra']) {
    const judge = createSilenceJudge(legacy);
    assert.deepEqual(persisted(judge.updateConfig({llmStrictness})), {...legacy,llmStrictness});
    judge.updateConfig({llmCustomHint:' x\n'+'y'.repeat(250)});
    const file = persisted(judge.updateConfig({threshold:0.4}));
    assert.deepEqual(file,{...legacy,threshold:0.4,llmStrictness,llmCustomHint:'x '+'y'.repeat(198)});
    const restored = createSilenceJudge(file);
    assert.equal(restored.getStats().llmStrictness,llmStrictness);
    assert.deepEqual(persisted(restored.updateConfig({llmStrictness:'relaxed',llmCustomHint:''})),
      {...file,llmStrictness:'relaxed',llmCustomHint:''});
  }
  const hintOnly = createSilenceJudge({...legacy,llmCustomHint:'abc'});
  assert.deepEqual(persisted(hintOnly.getConfig()),{...legacy,llmCustomHint:'abc'});
});
