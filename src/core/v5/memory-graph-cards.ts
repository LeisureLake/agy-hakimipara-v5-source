/**
 * 轻量按需记忆图谱决策卡与冷却去重器 (src/v5/memory-graph-cards.js)
 *
 * 仅消费已完成作用域与隐私过滤的安全事实候选，在 0-Token 本地路由下：
 * 1. 按当前消息词元重合度筛选高相关节点（不命中则 0 字节注入）；
 * 2. 提炼为极短行动决策卡（[偏好/雷区] / [近况钩子] / [背景参考]），上限 2 条、总计 ≤ 120 字；
 * 3. 会话级轮次冷却（默认 8 轮），防止同一条旧梗被反复注入复读。
 */

export interface GraphFactInput {
  id: string | number;
  kind?: string;
  category?: string;
  content: string;
  importance?: number;
}

export interface GraphCardResult {
  ids: string[];
  lines: string[];
}

const PREF_OR_TABOO_RE = /(?:喜欢|讨厌|最爱|雷区|忌口|习惯|反感|别劝|不要说|不爱吃|偏爱|风格)/;
const HOOK_RE = /(?:准备|打算|计划|下周|明天|周末|最近在|正在|面试|考试|赶工|卡关|通宵|项目|毕业设计)/;
const NOISE_QUERY_RE = /^(?:[哈啊哦嗯行好可以收到确实？?！!。.~～\s]+|\d{1,5}|[a-zA-Z]{1,3})$/i;

function extractBigrams(text: string): Set<string> {
  const clean = String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const tokens = new Set<string>();
  for (const seg of clean.split(/\s+/)) {
    if (!seg) continue;
    if (/^[a-z0-9]+$/.test(seg)) {
      if (seg.length >= 2) tokens.add(seg);
      continue;
    }
    if (seg.length === 1) continue;
    for (let i = 0; i < seg.length - 1; i += 1) {
      tokens.add(seg.slice(i, i + 2));
    }
  }
  return tokens;
}

function classifyCardTag(fact: GraphFactInput) {
  const text = String(fact.content || '');
  if (fact.kind === 'habit' || PREF_OR_TABOO_RE.test(text)) return '[偏好/雷区]';
  if (HOOK_RE.test(text)) return '[近况钩子]';
  return '[背景参考]';
}

function scoreOverlap(queryTokens: Set<string>, content: string) {
  const factTokens = extractBigrams(content);
  if (!factTokens.size) return 0;
  let hits = 0;
  for (const tok of queryTokens) {
    if (factTokens.has(tok)) hits += 1;
  }
  return hits;
}

export function createGraphCardSelector({
  cooldownTurns = 8,
  maxCards = 2,
  maxChars = 120,
} = {}) {
  const turnCounter = new Map<string, number>();
  const lastShown = new Map<string, Map<string, number>>();

  function bumpScopeTurn(scope: string) {
    const next = (turnCounter.get(scope) || 0) + 1;
    turnCounter.delete(scope);
    if (turnCounter.size >= 1024) turnCounter.delete(turnCounter.keys().next().value!);
    turnCounter.set(scope, next);
    return next;
  }

  function select({
    scope,
    query,
    facts,
  }: {
    scope: string;
    query: string;
    facts: GraphFactInput[];
  }): GraphCardResult {
    const q = String(query || '').trim();
    if (!scope || q.length < 4 || NOISE_QUERY_RE.test(q) || !Array.isArray(facts) || !facts.length) {
      return { ids: [], lines: [] };
    }
    const qTokens = extractBigrams(q);
    if (qTokens.size < 2) return { ids: [], lines: [] };

    const turn = bumpScopeTurn(scope);
    const seenMap = lastShown.get(scope);
    const ranked = facts
      .map((fact) => {
        const fid = String(fact.id ?? '');
        if (!fid || !fact.content) return null;
        if (seenMap && turn - (seenMap.get(fid) ?? -999) < cooldownTurns) return null;
        const overlap = scoreOverlap(qTokens, fact.content);
        if (overlap < 2) return null;
        const tag = classifyCardTag(fact);
        const bonus = tag === '[偏好/雷区]' ? 1.5 : tag === '[近况钩子]' ? 1.2 : 0.8;
        return { fid, tag, text: String(fact.content).replace(/\s+/g, ' ').trim(), score: overlap * bonus };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score);

    const ids: string[] = [];
    const lines: string[] = [];
    let used = 0;
    for (const item of ranked) {
      if (lines.length >= maxCards) break;
      const snippet = item.text.length > 44 ? `${item.text.slice(0, 43)}…` : item.text;
      const line = `- [图谱提炼] ${item.tag} ${snippet}`;
      if (used + line.length > maxChars && lines.length > 0) break;
      used += line.length;
      ids.push(item.fid);
      lines.push(line);
    }
    return { ids, lines };
  }

  function appendToLines(lines: string[], scope: string, query: string, facts?: GraphFactInput[] | null) {
    const res = select({ scope, query, facts: Array.isArray(facts) ? facts : [] });
    if (res.lines.length) lines.push(...res.lines);
    return res.ids;
  }

  function markDelivered(scope: string, ids?: string[]) {
    if (!scope || !ids?.length) return;
    const turn = turnCounter.get(scope) || 1;
    let seenMap = lastShown.get(scope);
    if (!seenMap) {
      seenMap = new Map();
      if (lastShown.size >= 1024) lastShown.delete(lastShown.keys().next().value!);
      lastShown.set(scope, seenMap);
    }
    for (const id of ids) {
      seenMap.delete(id);
      if (seenMap.size >= 128) seenMap.delete(seenMap.keys().next().value!);
      seenMap.set(id, turn);
    }
  }

  return { select, appendToLines, markDelivered };
}
