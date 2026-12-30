import fs from 'node:fs';
import { extractPublicVideo, extractFirstVideoCandidateUrl, type PublicVideoOptions } from './public-video-engine.js';
import type { AddressLookup } from './public-video-request.js';
export {
  ssrfSafeRequest, validatePublicTargetUrl, DEFAULT_MAX_EXTRACT_VIDEO_BYTES,
  SOCIAL_VIDEO_LINK_RE, extractFirstVideoCandidateUrl, isSsrfBlockedError,
  parseDirectVideoExtractCommand, sniffVideoContainer, parsePublicMediaHtml,
  pruneExtractedVideoCache, collectWeiboStatusDescriptor, extractPublicVideo,
  type MediaDescriptor, type PublicMediaResolver, type PublicVideoOptions,
} from './public-video-engine.js';

type BridgeOptions = Omit<PublicVideoOptions, 'lookupFn'> & { lookupFn?: object | undefined };
type BridgeResult = Awaited<ReturnType<typeof extractPublicVideo>> & { cacheKey?: string };
const PLATFORM_HOST =
  /(?:^|\.)(?:weibo\.com|weibo\.cn|t\.cn|sinaurl\.cn|xiaohongshu\.com|xhslink\.com|douyin\.com|iesdouyin\.com|bilibili\.com|b23\.tv|bili2233\.cn|x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)$/i;
/** Decide once before requesting bytes. A failed public request never retries through another implementation. */
export async function extractVideoFromSocialUrl(
  input: string,
  opts: BridgeOptions = {},
): Promise<BridgeResult> {
  const lookupFn = typeof opts.lookupFn === 'function' ? (opts.lookupFn as AddressLookup) : undefined;
  const candidate = extractFirstVideoCandidateUrl(input) || String(input ?? '').trim();
  if (
    !opts.resolver &&
    URL.canParse(candidate) &&
    PLATFORM_HOST.test(new URL(candidate).hostname) &&
    (await fs.promises.stat(new URL('../social-video-extractor.js', import.meta.url)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    }))?.isFile()
  ) {
    const legacy = await import('../social-video-extractor.js');
    if (legacy.extractVideoFromSocialUrl !== extractPublicVideo)
      return legacy.extractVideoFromSocialUrl(input, { ...opts, lookupFn });
  }
  return extractPublicVideo(input, { ...opts, lookupFn });
}
