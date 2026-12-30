import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RUNTIME = 'D:/codex/wt-beta-375-376/.runtime-ts';
const mod = (rel) => pathToFileURL(path.join(RUNTIME, rel)).href;

const { telegramPhoto } = await import(mod('src/bot-images.js'));
const { telegramMessage } = await import(mod('src/chat-bots.js'));
const { createSilenceJudge, normalizeSilenceJudgeConfig } = await import(mod('src/silence-judge.js'));
const { createDialogueTasks } = await import(mod('src/v5/semantic-memory.js'));

test('#375 telegramPhoto: 静态贴纸直取、动态/视频贴纸回退 thumbnail 或 thumb', () => {
  const staticSticker = { file_id: 'st-1', file_size: 1024, is_animated: false, is_video: false };
  assert.equal(telegramPhoto({ sticker: staticSticker })?.file_id, 'st-1');

  const animSticker = {
    file_id: 'anim-1',
    file_size: 2048,
    is_animated: true,
    is_video: false,
    thumbnail: { file_id: 'thumb-new', file_size: 512 },
    thumb: { file_id: 'thumb-old', file_size: 512 },
  };
  assert.equal(telegramPhoto({ sticker: animSticker })?.file_id, 'thumb-new');

  const videoSticker = {
    file_id: 'vid-1',
    file_size: 4096,
    is_animated: false,
    is_video: true,
    thumb: { file_id: 'vid-thumb', file_size: 1024 },
  };
  assert.equal(telegramPhoto({ sticker: videoSticker })?.file_id, 'vid-thumb');

  const oversizedThumb = {
    file_id: 'vid-2',
    is_animated: false,
    is_video: true,
    thumbnail: { file_id: 'too-big', file_size: 5 * 1024 * 1024 },
  };
  assert.equal(telegramPhoto({ sticker: oversizedThumb }), undefined);
});

test('#375 telegramMessage: 透传引用正文/划选引用/引用图，保持 @bot 偏移，跳过超级群话题根消息', () => {
  const bot = { id: 999, username: 'cat_bot' };

  // 1. 普通引用 + @bot 偏移在开头（拼接引用前缀后 addressed 仍为 true）
  const m1 = telegramMessage(
    {
      message_id: 10,
      chat: { type: 'supergroup', id: -1001, title: '测试群' },
      from: { id: 101, is_bot: false, first_name: '小明' },
      text: '@cat_bot 你怎么看？',
      entities: [{ offset: 0, length: 8, type: 'mention' }],
      reply_to_message: {
        message_id: 9,
        from: { id: 102, first_name: '小红' },
        text: '今晚八点开会讨论新版本',
      },
    },
    bot,
    true,
  );
  assert.equal(m1?.addressed, true);
  assert.equal(m1?.text, '[引用 小红：今晚八点开会讨论新版本] @cat_bot 你怎么看？');

  // 2. 划选部分引用优先 + 引用图片在当前消息无图时复用
  const m2 = telegramMessage(
    {
      message_id: 11,
      chat: { type: 'supergroup', id: -1001 },
      from: { id: 101, is_bot: false, first_name: '小明' },
      text: '看这张图',
      quote: { text: '局部划选文字' },
      reply_to_message: {
        message_id: 8,
        from: { id: 103, first_name: '老王' },
        caption: '整段原始图注',
        photo: [{ file_id: 'reply-img-1', file_size: 2048 }],
      },
    },
    bot,
    true,
  );
  assert.equal(m2?.photo, 'reply-img-1');
  assert.ok(m2?.text.startsWith('[图片] [引用 老王：[图片] 局部划选文字] 看这张图'));

  // 3. 超级群话题根消息不拼引用前缀
  const m3 = telegramMessage(
    {
      message_id: 12,
      chat: { type: 'supergroup', id: -1001 },
      from: { id: 101, is_bot: false, first_name: '小明' },
      is_topic_message: true,
      message_thread_id: 500,
      text: '话题内发言',
      reply_to_message: {
        message_id: 500,
        from: { id: 102, first_name: '管理员' },
        forum_topic_created: { name: '日常水群' },
      },
    },
    bot,
    true,
  );
  assert.equal(m3?.text, '话题内发言');
});

test('#376 silence-judge + semantic-memory: 严格度档位与自定义判据透传且保持向后兼容', async () => {
  // 默认兼容 relaxed
  const def = normalizeSilenceJudgeConfig({});
  assert.equal(def.llmStrictness, 'relaxed');
  assert.equal(def.llmCustomHint, '');

  // 规范化与截断
  const custom = normalizeSilenceJudgeConfig({
    mode: 'active',
    judgeDriver: 'llm-all',
    llmStrictness: 'strict',
    llmCustomHint: '  聊游戏可放宽\n他人互聊少插嘴  ',
  });
  assert.equal(custom.llmStrictness, 'strict');
  assert.equal(custom.llmCustomHint, '聊游戏可放宽 他人互聊少插嘴');

  // 透传到 judgeSilenceWithLlm 并拼入 System Prompt，同时保留 JSON 输出约束
  let capturedPrompt = '';
  const { judgeSilenceWithLlm } = createDialogueTasks({
    chatJsonWithMeta: async ({ systemPrompt }) => {
      capturedPrompt = systemPrompt;
      return { data: { speak: false, confidence: 0.9, reason: '他人互聊略过' }, model: 'test-flash' };
    },
    chatJson: async () => ({}),
  });

  const sj = createSilenceJudge(custom);
  const res = await sj.evaluateAsync({
    key: 'qq:group:1001',
    reason: 'free_chat',
    text: '你昨晚几点睡的呀',
    recentMessages: [],
    isDirect: false,
    llmJudge: (args) => judgeSilenceWithLlm(args),
  });
  assert.equal(res.blocked, true);
  assert.ok(capturedPrompt.includes('严格·少插嘴档'));
  assert.ok(capturedPrompt.includes('管理员补充判据'));
  assert.ok(capturedPrompt.includes('聊游戏可放宽 他人互聊少插嘴'));
  assert.ok(capturedPrompt.includes('严格返回 JSON 对象'));
});
