import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RUNTIME = 'D:/codex/wt-chat-quality/.runtime-ts';
const mod = (rel) => pathToFileURL(path.join(RUNTIME, rel)).href;

const { createSilenceJudge } = await import(mod('src/silence-judge.js'));
const { evaluateTurnMicroTactic } = await import(mod('src/turn-micro-tactics.js'));
const { createGraphCardSelector } = await import(mod('src/v5/memory-graph-cards.js'));
const { shouldPackLongForward, buildLongForwardNodes } = await import(mod('src/v5/group-interactions.js'));

test('silence-judge: 连续礼貌空转触发衰减拦截，直接点名与新提问不误伤', () => {
  const sj = createSilenceJudge({ mode: 'active', threshold: 0.45, judgeDriver: 'rule-only' });
  const now = Date.now();
  const stagnantRecent = [
    { isSelf: true, plain: '是呀我也觉得', time: now - 30_000 },
    { isSelf: false, plain: '确实挺不错的', time: now - 20_000 },
    { isSelf: true, plain: '哈哈对呀', time: now - 10_000 },
    { isSelf: false, plain: '慢慢来吧', time: now - 5_000 },
  ];

  // 非直接点名 + 连续平淡附和 -> 触发连续空转衰减并拦截
  const resStagnant = sj.evaluate({
    key: 'qq:group:1001',
    reason: 'free_chat',
    text: '那确实蛮好的',
    recentMessages: stagnantRecent,
    isDirect: false,
    nowMs: now,
  });
  assert.equal(resStagnant.blocked, true);
  assert.ok(resStagnant.reason.includes('连续空转衰减'));

  // 同一上下文下出现新提问 -> 不触发空转衰减，正常放行
  const resNewQuestion = sj.evaluate({
    key: 'qq:group:1001',
    reason: 'free_chat',
    text: '对了这个显卡驱动怎么更新啊？',
    recentMessages: stagnantRecent,
    isDirect: false,
    nowMs: now,
  });
  assert.equal(resNewQuestion.blocked, false);
  assert.ok(!resNewQuestion.reason.includes('连续空转衰减'));

  // 直接点名永远直通
  const resDirect = sj.evaluate({
    key: 'qq:group:1001',
    reason: 'atMention',
    text: '那确实蛮好的',
    recentMessages: stagnantRecent,
    isDirect: true,
    nowMs: now,
  });
  assert.equal(resDirect.blocked, false);
  assert.equal(resDirect.bypassed, true);
});

test('turn-micro-tactics: 明确收尾语与连续短平淡附和触发 wind_down，禁止句尾反问', () => {
  const r1 = evaluateTurnMicroTactic({ latestText: '那先这样，去睡了', isGroup: true });
  assert.equal(r1.mode, 'wind_down');
  assert.ok(r1.line.includes('严禁在句尾反问'));

  const r2 = evaluateTurnMicroTactic({
    latestText: '挺好的呀',
    recentHumanTexts: ['是呢', '确实呀', '有道理', '挺好的呀'],
    isGroup: false,
  });
  assert.equal(r2.mode, 'wind_down');

  // 普通单轮寒暄不受影响
  const r3 = evaluateTurnMicroTactic({ latestText: '今天阳光真好', isGroup: true });
  assert.equal(r3.mode, 'chat');
});

test('memory-graph-cards: 按需路由、0命中0注入、≤2条≤120字、确认后8轮冷却不复读', () => {
  const selector = createGraphCardSelector({ cooldownTurns: 8, maxCards: 2, maxChars: 120 });
  const facts = [
    { id: 1, kind: 'habit', content: '小明讨厌加班后被劝早睡，更喜欢一起吐槽老板' },
    { id: 2, kind: 'fact', content: '小明最近在准备周五的前端面试，压力有点大' },
    { id: 3, kind: 'fact', content: '群里大家周末约了去吃火锅' },
  ];

  // 1. 水词/短句 0 注入
  const noise = selector.select({ scope: 'qq:group:1', query: '哈哈', facts });
  assert.equal(noise.lines.length, 0);

  // 2. 不相关话题 0 注入
  const unrelated = selector.select({ scope: 'qq:group:1', query: '今天天气降温了记得穿羽绒服', facts });
  assert.equal(unrelated.lines.length, 0);

  // 3. 命中加班与面试 -> 提炼出偏好/雷区与近况钩子，≤2条、总长≤120字
  const hit1 = selector.select({ scope: 'qq:group:1', query: '刚加班完准备周五面试好累啊', facts });
  assert.ok(hit1.lines.length >= 1 && hit1.lines.length <= 2);
  assert.ok(hit1.lines.join('\n').length <= 120);
  assert.ok(hit1.lines.some((l) => l.includes('[偏好/雷区]') || l.includes('[近况钩子]')));

  // 4. 确认投递后立即冷却，下一轮同查询不再复读同一节点
  selector.markDelivered('qq:group:1', hit1.ids);
  const cooled = selector.select({ scope: 'qq:group:1', query: '刚加班完准备周五面试好累啊', facts });
  assert.equal(cooled.ids.filter((id) => hit1.ids.includes(id)).length, 0);

  // 5. 推进 8 轮后冷却解除，可再次按需注入
  for (let i = 0; i < 7; i++) {
    selector.select({ scope: 'qq:group:1', query: '随便聊点别的不相干的话题呀', facts });
  }
  const resumed = selector.select({ scope: 'qq:group:1', query: '刚加班完准备周五面试好累啊', facts });
  assert.ok(resumed.lines.length >= 1);
});

test('fact-check forward: 基米求真卡默认打包合并转发（即使未达普通长文阈值），支持显式关闭', () => {
  const fcCard = '🔍【基米求真】❌ 谣言\n📌 核验内容：网传某地停水三天\n🧾 查证结论：官方已辟谣。\n🔗 参考信源：市水务局\n🐾 猫猫锐评：别信营销号啦。';
  // 即使普通 longForward 未开启或字数未超 450，基米求真默认走合并转发
  assert.equal(shouldPackLongForward(fcCard, { enabled: false, minChars: 500 }), true);
  assert.equal(shouldPackLongForward(fcCard, { enabled: true, minChars: 500 }), true);
  // 显式关闭 factCheckForward 时尊重配置
  assert.equal(shouldPackLongForward(fcCard, { enabled: false, factCheckForward: false }), false);
  // 正常构建 OneBot 合并转发节点
  const nodes = buildLongForwardNodes(fcCard, { selfUserId: '10001', selfNickname: '哈基米' });
  assert.ok(nodes.length >= 1);
  assert.equal(nodes[0].type, 'node');
  assert.ok(JSON.stringify(nodes[0].data.content).includes('【基米求真】'));
});
