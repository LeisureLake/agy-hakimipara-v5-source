import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateTurnMicroTactic } from '../.runtime-ts/src/turn-micro-tactics.js';

// 第 112 轮独立验收的 56 条合成输入。原先只记录的正向反转句也要求保持普通聊天。
const variants = {
  chat: [
    '今天过得怎么样呀', '最近怎么样啊？', '晚上好呀大家', '你吃晚饭了吗',
    '早上好~今天天气不错', '周末有啥安排嘛', '哈哈哈哈笑死我了', '大家都在干嘛呢',
    '你今天心情还好吗~', '我心态炸了但今天好开心哈哈',
  ],
  help: [
    '这关boss咋过啊', '这个角色怎么出装比较好', '萌新求问这游戏咋玩', '我好菜啊，这图怎么打',
    '配队怎么搭才舒服', '能不能帮我看看这套装备行不行', '抽卡优先级怎么选',
    '打不过深渊咋办啊', '手残党求攻略推荐', '帮我挑一下武器呗',
    '显卡驱动崩溃了咋办', 'Docker容器崩溃了怎么看日志', 'Node进程内存溢出崩溃了',
    '有没有推荐的蓝牙耳机呀', '预算五千买啥笔记本好', '帮我看看这段文案顺不顺',
    '去日本旅游怎么规划路线', '求推荐几部好看的悬疑电影', '这个报错信息帮我分析下',
    '咋整啊兄弟们？？？', '帮看看😭', '求带飞，咋打这个本', '系统报错代码403啥意思',
  ],
  sad_stage1: [
    '今天被老板骂惨了好委屈', '心情好差，真的撑不住了', '我整个人都崩溃了，好想哭',
    '失恋了好难受睡不着', '感觉自己一无是处，好焦虑', '压力好大快喘不过气了',
    '今天考砸了心态崩了呜呜', '好孤独啊没人理解我',
  ],
  technical: [
    '软件闪退了怎么修', '服务器挂了怎么重启', '电脑蓝屏了怎么恢复数据', '网页打不开一直报502',
    '游戏启动直接报错闪退了', '网络连接断开重连不上咋整', 'VSCode卡死了怎么解决',
    '应用崩了。。。', '这程序真是把我整崩溃了怎么修',
  ],
  selfMockery: [
    '哈哈哈我真是个大冤种', '我太菜了又白给了一波', '笑死，手残实锤了',
    '非酋本酋，十连全歪', '我是笨比哈哈哈', '又菜又爱玩说的就是我',
  ],
};

test('D112 independent sample set is complete and unique', () => {
  const samples = Object.values(variants).flat();
  assert.equal(samples.length, 56);
  assert.equal(new Set(samples).size, 56);
});

for (const [intent, texts] of Object.entries(variants)) {
  for (const latestText of texts) {
    test('D112 group ' + intent + ' — ' + latestText, () => {
      const { mode } = evaluateTurnMicroTactic({ latestText, isGroup: true });
      if (intent === 'technical') assert.match(mode, /^(help|chat)$/);
      else if (intent === 'selfMockery') assert.doesNotMatch(mode, /^sad_/);
      else assert.equal(mode, intent);
    });
  }
}

for (const [latestText, expected] of [
  ['显卡驱动崩溃了，我也快崩溃了', 'sad_stage1'],
  ['进程崩溃了，我好难受咋办', 'sad_advice'],
  ['我好难过，咋办', 'sad_advice'],
  ['今天你推荐的电影很好看', 'chat'],
  ['你确定吗，帮看看', 'pushback'],
  ['/求推荐', 'chat'],
]) {
  test('D112 contrast — ' + latestText, () => {
    for (const isGroup of [false, true]) {
      assert.equal(evaluateTurnMicroTactic({ latestText, isGroup }).mode, expected);
    }
  });
}

test('D112 technical history never counts as an earlier personal disclosure', () => {
  const latestText = '我好难过';
  for (const [previous, expected] of [
    ['显卡驱动又崩溃了', 'sad_stage1'],
    ['Docker 容器崩溃了', 'sad_stage1'],
    ['Node 进程内存溢出崩溃了', 'sad_stage1'],
    ['容器崩溃了，我也崩溃了', 'sad_stage2'],
    ['好孤独啊没人理解我', 'sad_stage2'],
  ]) {
    const recentHumanTexts = [previous, latestText];
    assert.equal(evaluateTurnMicroTactic({ latestText, recentHumanTexts }).mode, expected, previous);
  }
});
