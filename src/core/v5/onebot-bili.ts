import type { Output, VideoContext } from '../onebot-mcp/contracts.js';
type VideoService = Pick<VideoContext, 'agentApi' | 'serializeModelData' | 'callerAuthHeaders'>;
type BiliMessageService = Pick<
  VideoContext,
  'agentApi' | 'serializeModelData' | 'callerAuthHeaders' | 'unquoteJsonString'
>;
import { formatVideoResult } from '../qq-model-view.js';
export async function biliStatus(
  { token = '' }: { token?: string | undefined },
  { agentApi, serializeModelData, callerAuthHeaders }: VideoService,
): Promise<Output> {
  try {
    const tok = String(token || '').trim();
    const data = await agentApi('/api/bili/agent/status', {
      timeoutMs: 15000,
      headers: callerAuthHeaders(tok),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `查询 B 站状态失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function qqComposeMusic(
  {
    key,
    token,
    score,
    replyText,
    throughSeq,
  }: { key: string; token: string; score: string | Record<string, unknown> } & {
    replyText?: string | undefined;
    throughSeq?: number | undefined;
  },
  { agentApi, serializeModelData }: Pick<VideoContext, 'agentApi' | 'serializeModelData'>,
): Promise<Output> {
  try {
    const tok = String(token || '').trim();
    const data = await agentApi('/api/socialV2/compose-music', {
      method: 'POST',
      timeoutMs: 125_000,
      ...(tok ? { headers: { 'x-agent-token': tok } } : {}),
      body: JSON.stringify({
        key: String(key || '').trim(),
        token: tok,
        score,
        ...(replyText ? { replyText: String(replyText) } : {}),
        ...(throughSeq !== undefined ? { throughSeq } : {}),
      }),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `编曲渲染或提交失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function biliReadVideo(
  {
    target,
    bvid,
    url,
    page,
    visual = 'native',
    forceRewatch = false,
    saveNote = '',
    includeSubtitles = true,
    includeComments = true,
    maxSubLines = 120,
    maxComments = 10,
    commentQuery,
    picturesOnly,
    cacheImages,
    token = '',
  }: {
    target?: string | undefined;
    bvid?: string | undefined;
    url?: string | undefined;
    page?: number | undefined;
    visual?: 'native' | 'grid' | 'auto' | 'cover' | 'none' | undefined;
    forceRewatch?: boolean | undefined;
    saveNote?: string | undefined;
    includeSubtitles?: boolean | undefined;
    includeComments?: boolean | undefined;
    maxSubLines?: number | undefined;
    commentQuery?: string | undefined;
    picturesOnly?: boolean | undefined;
    cacheImages?: boolean | undefined;
    maxComments?: number | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, callerAuthHeaders }: VideoService,
): Promise<Output> {
  try {
    const suppliedTargets = [target, bvid, url]
      .filter((v) => v !== undefined && String(v).trim() !== '')
      .map((v) => String(v).trim());
    if (suppliedTargets.length === 0) {
      return {
        content: [{ type: 'text', text: '读取 B 站视频失败：请提供 target、bvid 或 url 参数' }],
        isError: true,
      };
    }
    if (new Set(suppliedTargets).size > 1) {
      return {
        content: [
          {
            type: 'text',
            text: '读取 B 站视频失败：参数 target / bvid / url 传入了不一致的值，请只传一种写法',
          },
        ],
        isError: true,
      };
    }
    const resolvedTarget = suppliedTargets[0]!;
    const tok = String(token || '').trim();
    const noteText = String(saveNote || '').trim();
    if (noteText) {
      const saved = await agentApi('/api/bili/agent/video-note', {
        method: 'POST',
        body: JSON.stringify({
          target: resolvedTarget,
          ...(page ? { page } : {}),
          note: noteText,
        }),
        timeoutMs: 20000,
        headers: callerAuthHeaders(tok),
      });
      return {
        content: [
          {
            type: 'text',
            text: `[3天看片笔记已保存] ${saved?.key || resolvedTarget}（笔记缓存至 ${saved?.noteExpiresAt || '3天后'}；本地 mp4 视频文件会在 1 天后自动清理省空间，3 天内再次聊到该视频将直接复用此看片笔记，不再重复观看消耗 token）`,
          },
        ],
      };
    }
    const q = new URLSearchParams({
      target: resolvedTarget,
      ...(page ? { page: String(page) } : {}),
      visual: String(visual || 'native'),
      ...(forceRewatch ? { forceRewatch: '1' } : {}),
      subtitles: includeSubtitles === false ? '0' : '1',
      comments: includeComments === false ? '0' : '1',
      maxSubLines: String(maxSubLines),
      maxComments: String(maxComments),
      ...(commentQuery && { commentQuery }),
      ...(picturesOnly && { picturesOnly: '1' }),
      ...(cacheImages && { cacheImages: '1' }),
    });
    const data = await agentApi(`/api/bili/agent/video?${q.toString()}`, {
      timeoutMs: 240000,
      headers: callerAuthHeaders(tok),
    });
    return formatVideoResult(data, resolvedTarget, serializeModelData);
  } catch (error) {
    return {
      content: [{ type: 'text', text: `读取 B 站视频失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function biliSearchVideos(
  {
    keyword,
    query,
    page = 1,
    limit = 10,
    token = '',
  }: {
    keyword?: string | undefined;
    query?: string | undefined;
    page?: number | undefined;
    limit?: number | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, callerAuthHeaders }: VideoService,
): Promise<Output> {
  try {
    const resolvedKeyword = String(keyword ?? query ?? '').trim();
    if (!resolvedKeyword) {
      return {
        content: [{ type: 'text', text: '搜索 B 站视频失败：请提供 keyword（或 query）搜索关键词' }],
        isError: true,
      };
    }
    const q = new URLSearchParams({
      keyword: resolvedKeyword,
      page: String(page),
      limit: String(limit),
    });
    const tok = String(token || '').trim();
    const data = await agentApi(`/api/bili/agent/search?${q.toString()}`, {
      timeoutMs: 25000,
      headers: callerAuthHeaders(tok),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `搜索 B 站视频失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function biliGetInbox(
  {
    kind = 'all',
    limit = 15,
    token = '',
  }: {
    kind?: 'at' | 'all' | 'reply' | undefined;
    limit?: number | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, callerAuthHeaders }: VideoService,
): Promise<Output> {
  try {
    const q = new URLSearchParams({ kind, limit: String(limit) });
    const tok = String(token || '').trim();
    const data = await agentApi(`/api/bili/agent/inbox?${q.toString()}`, {
      timeoutMs: 25000,
      headers: callerAuthHeaders(tok),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `读取 B 站收件箱失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function biliGetDmMessages(
  {
    mid = '',
    limit = 20,
    token = '',
  }: { mid?: string | undefined; limit?: number | undefined; token?: string | undefined },
  { agentApi, serializeModelData, callerAuthHeaders }: VideoService,
): Promise<Output> {
  try {
    const q = new URLSearchParams({ mid: String(mid || ''), limit: String(limit) });
    const tok = String(token || '').trim();
    const data = await agentApi(`/api/bili/agent/dm-history?${q.toString()}`, {
      timeoutMs: 25000,
      headers: callerAuthHeaders(tok),
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `读取 B 站私信记录失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function biliSendDm(
  {
    toMid = '',
    text = '',
    stickerId = '',
    token = '',
  }: {
    toMid?: string | undefined;
    text?: string | undefined;
    stickerId?: string | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, callerAuthHeaders, unquoteJsonString }: BiliMessageService,
): Promise<Output> {
  try {
    const tok = String(token || '').trim();
    const data = await agentApi('/api/bili/agent/send-dm', {
      method: 'POST',
      headers: callerAuthHeaders(tok),
      body: JSON.stringify({
        toMid: String(toMid || ''),
        text: unquoteJsonString(String(text || '')),
        stickerId: String(stickerId || ''),
      }),
      timeoutMs: 35000,
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `发送 B 站私信失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}

export async function biliReplyComment(
  {
    bvid = '',
    oid = '',
    type = 1,
    root = '',
    parent = '',
    message,
    stickerId = '',
    token = '',
  }: { message: string } & {
    bvid?: string | undefined;
    oid?: string | undefined;
    type?: number | undefined;
    root?: string | undefined;
    parent?: string | undefined;
    stickerId?: string | undefined;
    token?: string | undefined;
  },
  { agentApi, serializeModelData, callerAuthHeaders, unquoteJsonString }: BiliMessageService,
): Promise<Output> {
  try {
    const tok = String(token || '').trim();
    const data = await agentApi('/api/bili/agent/send-comment', {
      method: 'POST',
      headers: callerAuthHeaders(tok),
      body: JSON.stringify({
        bvid: String(bvid || ''),
        oid: String(oid || ''),
        type: Number(type) || 1,
        root: String(root || ''),
        parent: String(parent || ''),
        message: unquoteJsonString(String(message || '')),
        stickerId: String(stickerId || ''),
      }),
      timeoutMs: 35000,
    });
    return { content: [{ type: 'text', text: serializeModelData(data) }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: `发表 B 站评论失败：${(error as Error)?.message ?? error}` }],
      isError: true,
    };
  }
}
