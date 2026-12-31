import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateTurnMicroTactic } from '../.runtime-ts/src/turn-micro-tactics.js';

const cases = {
  chat: ['你今天怎么样啊', '你最近怎么样？', '你怎么了呀？', '今天阳光真好', '/帮我看看'],
  help: [
    '系统崩溃了怎么办', '系统崩溃了怎么恢复', '客户端崩溃了', '游戏又崩溃了咋办',
    '咋配装', '我好菜，咋打', '我好菜，能不能帮我选装备', '帮我看看',
    '联机游戏崩溃了怎么修', '这把我好菜，怎么配装', '怎么打', '咋 出装？',
    '我好烦，这关咋打', '教教我', '我好菜，帮我选装备', '你今天怎么样啊，能不能帮我看看？',
    '怎么样才能恢复存档？',
  ],
  sad_stage1: ['今天我崩溃了', '打游戏打到我崩溃了', '客户端崩溃了，我也崩溃了'],
  sad_advice: ['我快崩溃了怎么办', '系统崩溃了，我好难受怎么办'],
  banter: ['你好菜', '你怎么这么菜鸡啊', '你咋这么笨猫'],
  pushback: ['你确定吗，帮我看看'],
  sincere_ai: ['你到底是不是AI，帮我看看'],
  reliance: ['只有你懂我，帮我看看'],
  meh: ['嗯'],
};

for (const [mode, texts] of Object.entries(cases)) {
  for (const latestText of texts) {
    test(`#367 ${latestText} → ${mode}`, () => {
      const result = evaluateTurnMicroTactic({ latestText });
      assert.equal(result.mode, mode);
      assert.deepEqual(Object.keys(result).sort(), ['line', 'mode']);
      if (mode === 'chat') assert.equal(result.line, '');
      else assert.match(result.line, /^【接话分寸】.{1,69}$/);
    });
  }
}

test('#367 previous technical crashes do not advance emotional support', () => {
  const latestText = '我好难过';
  for (const [previous, mode] of [['系统又崩溃了', 'sad_stage1'], ['我又崩溃了', 'sad_stage2']]) {
    const recentHumanTexts = [previous, latestText];
    assert.equal(evaluateTurnMicroTactic({ latestText, recentHumanTexts }).mode, mode);
  }
});
