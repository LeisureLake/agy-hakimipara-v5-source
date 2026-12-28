interface Discussion {
  title?: string;
  body?: string;
  number?: number;
  url?: string;
  updatedAt?: string;
  comments?: number | { totalCount: number };
  commentsCount?: number;
  upvoteCount?: number;
  reactionGroups?: { content?: string; users?: { totalCount?: number }; totalCount?: number }[];
  reactions?: Record<string, number>;
}
type Stats = ReturnType<typeof aggregateDiscussionReactions>;
type Draft = ReturnType<typeof buildDiscussionSeedDraft>;
interface Item {
  id?: string;
  name?: string;
  title?: string;
  tagline?: string;
  description?: string;
  summary?: string;
  author?: string | { name?: string; github?: string };
  version?: string;
  license?: string;
  variants?: Record<string, { name?: string; tagline?: string }>;
  downloads?: number;
  stats?: Partial<Stats> & { downloads?: number };
  [key: string]: unknown;
}
interface Catalog {
  cards?: Item[];
  modules?: Item[];
  plugins?: Item[];
  extensions?: Item[];
  [key: string]: unknown;
}
interface DownloadRow {
  name?: string;
  file?: string;
  hits?: number | { total?: number };
}
interface MergeOptions {
  mode?: string;
  repo?: string;
  generatedAt?: string;
  downloadsMap?: Map<string, number> | null;
}
interface DownloadOptions {
  owner?: string;
  repo?: string;
  branch?: string;
  period?: string;
  fetchImpl?: typeof fetch;
}
interface FetchOptions extends DownloadOptions {
  categorySlug?: string;
  token?: string;
  maxPages?: number;
}
interface CreateOptions {
  repositoryId?: string;
  categoryId?: string;
  drafts?: Draft[];
  token?: string;
  fetchImpl?: typeof fetch;
}
interface GraphOptions {
  token: string;
  query: string;
  variables?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}
interface Category {
  id: string;
  slug?: string;
  name?: string;
}
interface GraphData {
  repository?: {
    id: string;
    discussionCategories?: { nodes?: Category[] };
    discussions?: { nodes?: Discussion[]; pageInfo?: { hasNextPage: boolean; endCursor?: string } };
  };
  createDiscussion?: { discussion?: Discussion };
}

/**
 * 零服务器成本 GitHub Discussions 点赞热度聚合与自动建帖同步引擎 (src/discussions-stats-sync.js)
 *
 * 同时赋能两套静态开源生态（无需任何自建后端数据库）：
 * 1. `mode: "cards"` — 角色卡集市（兼容 `SparkBubble/agy-soul-cards` `index.json` / `stats.json`）
 * 2. `mode: "mods"`  — AGY 扩展市场（`market-catalog/index.json` / `mods-registry` 分支）
 */
import { createHash } from 'node:crypto';

export const POSITIVE_REACTION_CONTENTS = Object.freeze([
  'THUMBS_UP',
  'HEART',
  'HOORAY',
  'ROCKET',
  'LAUGH',
  'EYES',
]);

const BODY_MARKER_RE = /<!--\s*(?:soul-card-id|mod-id|item-id)\s*:\s*([a-z0-9][a-z0-9._-]{0,63})\s*-->/i;
const TITLE_TAG_RE = /\[\s*(?:card|soul|mod|ext|plugin)\s*:\s*([a-z0-9][a-z0-9._-]{0,63})\s*\]/i;
const SAFE_DISCUSSION_URL_RE =
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/discussions\/\d+\/?$/;

export function sanitizeDiscussionUrl(rawUrl: unknown) {
  const s = String(rawUrl ?? '').trim();
  return SAFE_DISCUSSION_URL_RE.test(s) ? s.replace(/\/$/, '') : '';
}

export function extractDiscussionItemId(discussion: Discussion = {}) {
  const body = String(discussion?.body ?? '');
  const bodyHit = BODY_MARKER_RE.exec(body);
  if (bodyHit?.[1]) return bodyHit[1].toLowerCase();

  const title = String(discussion?.title ?? '');
  const titleHit = TITLE_TAG_RE.exec(title);
  if (titleHit?.[1]) return titleHit[1].toLowerCase();

  return '';
}

export function aggregateDiscussionReactions(discussion: Discussion = {}) {
  const breakdown: Record<string, number> = {};
  let likes = 0;

  if (Array.isArray(discussion?.reactionGroups)) {
    for (const grp of discussion.reactionGroups) {
      const content = String(grp?.content || '')
        .trim()
        .toUpperCase();
      const count = Math.max(0, Number(grp?.users?.totalCount ?? grp?.totalCount ?? 0) || 0);
      if (!content || count <= 0) continue;
      breakdown[content] = count;
      if (POSITIVE_REACTION_CONTENTS.includes(content)) {
        likes += count;
      }
    }
  } else if (discussion?.reactions && typeof discussion.reactions === 'object') {
    for (const key of POSITIVE_REACTION_CONTENTS) {
      const c = Math.max(
        0,
        Number(discussion.reactions[key] ?? discussion.reactions[key.toLowerCase()] ?? 0) || 0,
      );
      if (c > 0) {
        breakdown[key] = c;
        likes += c;
      }
    }
    if (likes === 0 && Number(discussion.reactions.totalCount) > 0) {
      likes = Math.max(0, Number(discussion.reactions.totalCount) || 0);
    }
  } else if (Number(discussion?.upvoteCount) > 0) {
    likes = Math.max(0, Number(discussion.upvoteCount) || 0);
  }

  const upvoteCount = Math.max(0, Number(discussion?.upvoteCount) || 0);
  const totalLikes = Math.max(likes, upvoteCount);
  const comments = Math.max(
    0,
    Number(
      (typeof discussion.comments === 'object' ? discussion.comments?.totalCount : undefined) ??
        discussion?.commentsCount ??
        discussion?.comments ??
        0,
    ) || 0,
  );
  const number = Math.max(0, Number(discussion?.number) || 0);
  const discussionUrl = sanitizeDiscussionUrl(discussion?.url);

  return {
    likes: totalLikes,
    upvotes: upvoteCount,
    comments,
    reactions: breakdown,
    discussionNumber: number,
    discussionUrl,
    updatedAt: String(discussion?.updatedAt || ''),
  };
}

export function buildStatsMapFromDiscussions(discussions: Discussion[] = []) {
  const byId = new Map<string, Stats>();
  for (const disc of Array.isArray(discussions) ? discussions : []) {
    const itemId = extractDiscussionItemId(disc);
    if (!itemId) continue;
    const agg = aggregateDiscussionReactions(disc);
    const existing = byId.get(itemId);
    // 若同一条目历史上有重复 Discussion，保留编号更早（官方主帖）或互动更高的一条
    if (
      !existing ||
      agg.likes > existing.likes ||
      (agg.likes === existing.likes && agg.discussionNumber < existing.discussionNumber)
    ) {
      byId.set(itemId, agg);
    }
  }
  return byId;
}

export function buildDiscussionSeedDraft(item: Item = {}, { mode = 'cards', repo = '' } = {}) {
  const id = String(item.id || '')
    .trim()
    .toLowerCase();
  if (!id) throw new Error('条目缺少有效 id');
  const isMod = mode === 'mods';
  const markerKey = isMod ? 'mod-id' : 'soul-card-id';
  const prefix = isMod ? 'mod' : 'card';
  const displayName = String(
    item.name || item.title || item?.variants?.['zh-CN']?.name || item?.variants?.en?.name || id,
  ).trim();
  const tagline = String(
    item.tagline || item.description || item.summary || item?.variants?.['zh-CN']?.tagline || '',
  ).trim();
  const authorName =
    typeof item.author === 'object'
      ? String(item.author?.name || item.author?.github || '').trim()
      : String(item.author || '').trim();

  const title = `[${prefix}:${id}] ${displayName}`;
  const bodyLines = [
    `<!-- ${markerKey}: ${id} -->`,
    `<!-- item-id: ${id} -->`,
    `## ${displayName} (\`${id}\`)`,
    '',
    ...(tagline ? [`> ${tagline}`, ''] : []),
    `- **类型**：${isMod ? 'AGY 扩展模块 (MOD)' : 'Soul 角色卡'}`,
    ...(item.version ? [`- **当前版本**：\`v${item.version}\``] : []),
    ...(authorName ? [`- **创作者**：${authorName}`] : []),
    ...(item.license ? [`- **协议**：\`${item.license}\``] : []),
    ...(repo ? [`- **仓库**：\`${repo}\``] : []),
    '',
    '欢迎在本帖顶部点表情（👍 / ❤️ / 🎉 / 🚀）为该作品投票支持，或在下方留言交流使用体验与改进建议！',
    'GitHub Actions 会定时将本帖表情点赞数与评论数零服务器同步至静态热度榜 `stats.json`。',
  ];

  return {
    id,
    title,
    body: bodyLines.join('\n') + '\n',
  };
}

export function extractCatalogItems(catalogObj: Catalog = {}, mode = 'auto') {
  if (mode === 'cards' || (mode === 'auto' && Array.isArray(catalogObj?.cards))) {
    return {
      resolvedMode: 'cards',
      listKey: 'cards',
      items: Array.isArray(catalogObj?.cards) ? catalogObj.cards : [],
    };
  }
  if (Array.isArray(catalogObj?.modules)) {
    return { resolvedMode: 'mods', listKey: 'modules', items: catalogObj.modules };
  }
  if (Array.isArray(catalogObj?.plugins)) {
    return { resolvedMode: 'mods', listKey: 'plugins', items: catalogObj.plugins };
  }
  if (Array.isArray(catalogObj?.extensions)) {
    return { resolvedMode: 'mods', listKey: 'extensions', items: catalogObj.extensions };
  }
  return { resolvedMode: mode === 'mods' ? 'mods' : 'cards', listKey: 'cards', items: [] };
}

export function planMissingDiscussions(
  catalogObj: Catalog = {},
  discussions: Discussion[] = [],
  { mode = 'auto', repo = '' } = {},
) {
  const { resolvedMode, items } = extractCatalogItems(catalogObj, mode);
  const statsMap = buildStatsMapFromDiscussions(discussions);
  const existing = [];
  const missing = [];

  for (const item of items) {
    const id = String(item?.id || '')
      .trim()
      .toLowerCase();
    if (!id) continue;
    if (statsMap.has(id)) {
      existing.push({ id, ...statsMap.get(id) });
    } else {
      missing.push(buildDiscussionSeedDraft(item, { mode: resolvedMode, repo }));
    }
  }
  return { mode: resolvedMode, existing, missing };
}

/**
 * 解析 jsDelivr 公开文件统计 API 响应，将 /packages/<id>-v<ver>.zip 累加为按插件 ID 归属的真实下载量 Map。
 */
export function parseJsDelivrDownloadCounts(payload: DownloadRow[] | { files?: DownloadRow[] } | null) {
  const counts = new Map<string, number>();
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.files) ? payload.files : [];
  for (const row of list) {
    const rawName = String(row?.name || row?.file || '').trim();
    const hits = Math.max(
      0,
      Number((typeof row.hits === 'object' ? row.hits?.total : undefined) ?? row?.hits ?? 0) || 0,
    );
    if (!rawName || hits <= 0) continue;
    const m = rawName.match(/(?:^|\/)packages\/([a-z][a-z0-9-]{1,47})-v[0-9][^/]*\.zip$/i);
    if (!m?.[1]) continue;
    const id = m[1].toLowerCase();
    counts.set(id, (counts.get(id) || 0) + hits);
  }
  return counts;
}

/**
 * 零服务器拉取 jsDelivr 公开文件命中统计（无需 Token，失败静默返回空 Map）。
 */
export async function fetchJsDelivrDownloadStats({
  owner,
  repo,
  branch = 'mods-registry',
  period = 'year',
  fetchImpl = fetch,
}: DownloadOptions = {}) {
  if (!owner || !repo || typeof fetchImpl !== 'function') return new Map<string, number>();
  const safePeriod = ['day', 'week', 'month', 'quarter', 'year'].includes(period) ? period : 'year';
  const url = `https://data.jsdelivr.com/v1/stats/packages/gh/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}@${encodeURIComponent(branch)}/files?period=${safePeriod}`;
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'agy-hakimipara-stats-sync' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return new Map<string, number>();
    const data = await res.json();
    return parseJsDelivrDownloadCounts(data);
  } catch {
    return new Map<string, number>();
  }
}

export function mergeStatsIntoCatalog(
  catalogObj: Catalog = {},
  discussionsOrMap: Map<string, Stats> | Discussion[] = [],
  {
    mode = 'auto',
    repo = '',
    generatedAt = new Date().toISOString(),
    downloadsMap = null,
  }: MergeOptions = {},
) {
  const statsMap =
    discussionsOrMap instanceof Map ? discussionsOrMap : buildStatsMapFromDiscussions(discussionsOrMap);
  const dlMap = downloadsMap instanceof Map ? downloadsMap : new Map<string, number>();
  const { resolvedMode, listKey, items } = extractCatalogItems(catalogObj, mode);

  const itemsStatsRecord: Record<string, Partial<Stats> & { downloads: number }> = {};
  let totalLikes = 0;
  let totalComments = 0;
  let totalDownloads = 0;

  const nextItems = items.map((item) => {
    const id = String(item?.id || '')
      .trim()
      .toLowerCase();
    const hit = id ? statsMap.get(id) : null;
    const prevStats = item?.stats && typeof item.stats === 'object' ? item.stats : {};
    const prevDl = Math.max(0, Number(item?.downloads ?? prevStats.downloads) || 0);
    const liveDl = id ? Math.max(0, Number(dlMap.get(id)) || 0) : 0;
    const downloads = Math.max(prevDl, liveDl);
    const mergedStats = hit
      ? {
          likes: hit.likes,
          comments: hit.comments,
          downloads,
          ...(hit.discussionNumber ? { discussionNumber: hit.discussionNumber } : {}),
          ...(hit.discussionUrl ? { discussionUrl: hit.discussionUrl } : {}),
          ...(Object.keys(hit.reactions || {}).length ? { reactions: hit.reactions } : {}),
        }
      : {
          likes: Math.max(0, Number(prevStats.likes) || 0),
          comments: Math.max(0, Number(prevStats.comments) || 0),
          downloads,
          ...(prevStats.discussionUrl
            ? { discussionUrl: sanitizeDiscussionUrl(prevStats.discussionUrl) }
            : {}),
        };
    if (id) {
      itemsStatsRecord[id] = mergedStats;
      totalLikes += mergedStats.likes;
      totalComments += mergedStats.comments;
      totalDownloads += downloads;
    }
    return {
      ...item,
      downloads,
      stats: mergedStats,
    };
  });

  const nextCatalog = {
    ...catalogObj,
    [listKey]: nextItems,
    statsUpdatedAt: generatedAt,
  };

  const statsJson = {
    schemaVersion: 1,
    mode: resolvedMode,
    ...(repo ? { repository: repo } : {}),
    generatedAt,
    totals: {
      items: Object.keys(itemsStatsRecord).length,
      linkedDiscussions: statsMap.size,
      likes: totalLikes,
      comments: totalComments,
      downloads: totalDownloads,
    },
    items: itemsStatsRecord,
  };
  const digest = createHash('sha256').update(JSON.stringify(itemsStatsRecord)).digest('hex');

  return {
    mode: resolvedMode,
    catalog: nextCatalog,
    statsJson: { ...statsJson, sha256: digest },
  };
}

const LIST_DISCUSSIONS_QUERY = `
query ListRepoDiscussions($owner: String!, $repo: String!, $categoryId: ID, $cursor: String) {
  repository(owner: $owner, name: $repo) {
    id
    discussionCategories(first: 25) {
      nodes { id name slug }
    }
    discussions(first: 50, categoryId: $categoryId, after: $cursor, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        body
        url
        upvoteCount
        updatedAt
        comments { totalCount }
        reactionGroups {
          content
          users { totalCount }
        }
      }
    }
  }
}
`;

const CREATE_DISCUSSION_MUTATION = `
mutation CreateItemDiscussion($repositoryId: ID!, $categoryId: ID!, $title: String!, $body: String!) {
  createDiscussion(input: { repositoryId: $repositoryId, categoryId: $categoryId, title: $title, body: $body }) {
    discussion {
      number
      title
      body
      url
      upvoteCount
      updatedAt
    }
  }
}
`;

export async function graphqlRequest({ token, query, variables = {}, fetchImpl = fetch }: GraphOptions) {
  if (!token) throw new Error('调用 GitHub GraphQL API 需要提供 GITHUB_TOKEN');
  const res = await fetchImpl('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/vnd.github+json',
      'user-agent': 'agy-hakimipara-discussions-stats-sync',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`GitHub GraphQL HTTP ${res.status}`);
  }
  const payload: { data?: GraphData; errors?: { message?: string }[] } = await res.json();
  if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
    throw new Error(`GitHub GraphQL 错误: ${payload.errors.map((e) => e.message).join('; ')}`);
  }
  return payload?.data || {};
}

export async function fetchRepoDiscussionsGraphql({
  owner,
  repo,
  categorySlug = '',
  token = process.env.GITHUB_TOKEN || '',
  fetchImpl = fetch,
  maxPages = 10,
}: FetchOptions = {}) {
  const discussions: Discussion[] = [];
  let cursor: string | null = null;
  let repositoryId = '';
  let categories: Category[] = [];
  let resolvedCategoryId: string | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const data = await graphqlRequest({
      token,
      query: LIST_DISCUSSIONS_QUERY,
      variables: { owner, repo, categoryId: resolvedCategoryId, cursor },
      fetchImpl,
    });
    const repoNode = data?.repository;
    if (!repoNode) throw new Error(`未找到仓库 ${owner}/${repo}`);
    repositoryId = repoNode.id || repositoryId;
    if (page === 0) {
      categories = Array.isArray(repoNode.discussionCategories?.nodes)
        ? repoNode.discussionCategories.nodes
        : [];
      if (categorySlug) {
        const hitCat = categories.find(
          (c) =>
            String(c.slug || '').toLowerCase() === categorySlug.toLowerCase() ||
            String(c.name || '').toLowerCase() === categorySlug.toLowerCase(),
        );
        if (hitCat && !resolvedCategoryId) {
          resolvedCategoryId = hitCat.id;
          // 重新按精确 categoryId 拉第一页
          cursor = null;
          continue;
        }
      }
    }
    const conn = repoNode.discussions;
    for (const node of Array.isArray(conn?.nodes) ? conn.nodes : []) {
      if (node) discussions.push(node);
    }
    if (!conn?.pageInfo?.hasNextPage || !conn?.pageInfo?.endCursor) break;
    cursor = conn.pageInfo.endCursor;
  }

  return { repositoryId, categories, categoryId: resolvedCategoryId || '', discussions };
}

export async function createMissingDiscussionsGraphql({
  repositoryId,
  categoryId,
  drafts = [],
  token = process.env.GITHUB_TOKEN || '',
  fetchImpl = fetch,
}: CreateOptions = {}) {
  if (!repositoryId || !categoryId) {
    throw new Error('自动创建 Discussion 需要有效的 repositoryId 与 categoryId');
  }
  const created = [];
  for (const draft of drafts) {
    const data = await graphqlRequest({
      token,
      query: CREATE_DISCUSSION_MUTATION,
      variables: {
        repositoryId,
        categoryId,
        title: draft.title,
        body: draft.body,
      },
      fetchImpl,
    });
    const node = data?.createDiscussion?.discussion;
    if (node) created.push(node);
  }
  return created;
}
