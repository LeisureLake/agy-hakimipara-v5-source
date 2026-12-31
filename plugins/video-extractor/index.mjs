const help = '🎬 外链视频提取用法：发送「.提取视频 <微博/小红书/抖音/B站/X链接>」，或引用一条带视频链接/卡片的消息回复「.提取视频」，即可免唤醒 0-Token 提取 MP4 视频直发群里。';
const supported = /^[/.。#!！]\s*(?:提取视频|解析视频|扒视频|转视频|搬视频)$/u;

function plan({ payload }) {
  const { command, urls } = payload;
  if (typeof command !== 'string' || !supported.test(command.trim())) return { kind: 'none' };
  // The host owns and orders candidates. Only return an index, never a URL.
  if (Array.isArray(urls) && typeof urls[0] === 'string' && urls[0].trim()) {
    return { kind: 'extract', index: 0 };
  }
  return { kind: 'help', text: help };
}

function clip(value) {
  return value.slice(0, 48).replace(/[\uD800-\uDBFF]$/, '').toWellFormed();
}

function describe({ payload, config }) {
  const platform = typeof payload.platform === 'string' ? payload.platform : '';
  const title = typeof payload.title === 'string' ? payload.title : '';
  const suffix = title && config?.compact !== true ? '：' + clip(title) : '';
  const stem = clip((title || platform).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim()) || 'video';
  return { captionLine: '🎬 ' + platform + '视频' + suffix, fileName: stem + '.mp4' };
}

export default {
  id: 'video-extractor',
  name: '外链视频提取',
  description: '按命令与引用选择视频候选，生成 QQ 说明与微信文件名。下载和投递仍由宿主控制。',
  api: 1,
  version: '1.0.0',
  module: 'daily',
  capabilities: [],
  hostAccess: ['policy'],
  settings: [
    { key: 'compact', type: 'boolean', label: '精简说明（仅显示视频平台，保留文件名）', default: false },
  ],
  actions: {
    plan: { label: '选择视频候选', run: plan },
    describe: { label: '生成视频说明', run: describe },
  },
};
