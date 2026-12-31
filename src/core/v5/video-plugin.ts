import { stripLeadingAtMentions } from '../idiom-analyzer.js';
import { truncateText } from '../md-to-plain.js';
import { parseDirectVideoExtractCommand } from './social-video-format.js';

type Quote = { text?: string; plain?: string };
type Video = { platform: string; title?: string | null | undefined };

// First-party policy only. Lookup, download, recall and delivery stay with the host.
export const videoPlugin = {
  enabled: (tools?: {sendExtractedVideo?: boolean}) => tools?.sendExtractedVideo !== false,
  reserves: (text: string) => Boolean(parseDirectVideoExtractCommand(text)),
  help: '🎬 外链视频提取用法：发送「.提取视频 <微博/小红书/抖音/B站/X链接>」，或引用一条带视频链接/卡片的消息回复「.提取视频」，即可免唤醒 0-Token 提取 MP4 视频直发群里。',

  match(plain: string, quotedText: string | undefined, local: Quote | null, text: string) {
    // Preserve a single candidate pool so recognized social URLs still outrank generic links.
    const quoted = [quotedText, local?.text, local?.plain, text].filter(Boolean).join('\n');
    return parseDirectVideoExtractCommand(stripLeadingAtMentions(plain), quoted);
  },

  describe({ platform, title }: Video) {
    const captionLine = `🎬 ${platform}视频${title ? '：' + truncateText(title, 48) : ''}`;
    const safeTitle = String(title || platform || 'video')
      .replace(/[\\/:*?"<>|\r\n]+/g, '_')
      .trim()
      .slice(0, 48) || 'video';
    return { captionLine, fileName: `${safeTitle}.mp4` };
  },

  failure(error: unknown) {
    return `⚠️ 视频提取失败：${truncateText(String(error instanceof Error ? error.message : error), 120)}`;
  },
};
