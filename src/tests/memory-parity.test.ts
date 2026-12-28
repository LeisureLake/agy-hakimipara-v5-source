const runtimeRoot = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
import * as shared from '../core/shared-memory.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as links from '../core/memory/linked-groups.js';
import * as growth from '../core/memory/personality-growth.js';
import * as bm25 from '../core/bm25-search.js';
import * as cat from '../core/cat-memory-v20.js';
import * as sensitive from '../core/sensitive.js';
import { DatabaseSync } from 'node:sqlite';
import * as lexical from '../core/memory/lexical-recall.js';
import { createRecallScope } from '../core/memory/recall-scope.js';
import { buildClusterWhereSql } from '../core/memory/sqlite-identity-and-epochs.js';
import * as schema from '../core/memory/schema-and-migrations.js';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as heuristics from '../core/memory/text-and-member-heuristics.js';
import * as heart from '../core/memory/hakimi-heart-core.js';
import * as emotion from '../core/memory/hakimi-heart-engine.js';
import * as lunar from '../core/lunar-days.js';
import * as graph from '../core/word-graph.js';
import * as history from '../core/memory/self-promises-and-history.js';
import * as diary from '../core/memory/role-bond-diary.js';
import * as affection from '../core/affection-system.js';
import * as prompt from '../core/memory/prompt-injection.js';
import { createIdentityLinkHelpers } from '../core/memory/sqlite-identity-and-epochs.js';
import * as wiki from '../core/memory/wiki-dlq-and-relations.js';
import * as stars from '../core/memory/star-map-and-backfill.js';
import { safeParseJsonArray } from '../core/memory/profile-json.js';
import {
  isPrivateProfileGroupId,
  formatProfileScope,
} from '../core/memory/sqlite-identity-and-epochs.js';
import * as profiles from '../core/memory/affection-and-profiles.js';
import * as sleep from '../core/memory/sleep-consolidation.js';
import { isWechatGroupId } from '../core/memory/sqlite-identity-and-epochs.js';

const legacy = (name: string) => import(pathToFileURL(resolve('compat/src/memory', name + '.js')).href);

test('4.9.10 linked groups retain direction, alias and remark precedence', async () => {
  const old: typeof links = await legacy('linked-groups');
  function run(api: typeof links) {
    const rules = api.normalizeLinkedGroupsConfigList([
      {
        sourceScope: 'group:12345',
        targetScope: 'wechat:group:99999',
        direction: 'source_to_target',
        memberAliases: [{ qqUserId: '12345', wxUserId: 'wechat:private:wx_a' }],
        aliasNotePriority: 'qq_remark_then_wx',
      },
      { sourceScope: '12345', targetScope: 'qq:group:12345' },
      null,
    ]);
    assert.equal(rules.length, 1);
    const alias = api.resolveLinkedGroupMemberAlias({
      pOwner: '67890',
      rule: rules[0]!,
      resolveWechatUid: () => 67890,
      lookupFriendRemark: (platform) => platform + ' remark',
      lookupGroupCard: () => 'public card',
    });
    assert.ok(alias);
    return {
      rules,
      alias,
      source: api.resolveLinkedGroupPeers('qq:group:12345', rules),
      target: api.resolveLinkedGroupPeers('wechat:group:99999', rules),
    };
  }
  assert.deepEqual(run(links), run(old));
});

test('4.9.10 personality profiles round trip between versions without crossing scopes', async () => {
  const old: typeof growth = await legacy('personality-growth');
  function run(first: typeof growth, second: typeof growth) {
    const data = new Map<string, growth.GrowthState>();
    const open = (api: typeof growth) =>
      api.createPersonalityGrowth({
        store: {
          read: (scope) => structuredClone(data.get(scope) ?? null),
          save: (k, v) => {
            data.set(k, structuredClone(v));
          },
          remove: (k) => {
            data.delete(k);
          },
          scopes: () => [...data.keys()].map((scope) => ({ scope })),
        },
        resolveOwnerQq: () => '12345',
        resolveOwnerWechatId: () => '67890',
        writeAudit() {},
        isClosed: () => false,
      });
    const user = 'qq:private:12345',
      group = 'qq:group:55555',
      t = 1700000000000,
      next = t + 86400000;
    const start = open(first);
    start.command(user, '开启', '', t);
    start.command(group, '本群开启', '', t);
    start.observe(user, '12345', '下次一起摄影', t);
    start.observe(group, '11111', '我喜欢美食', t);
    const current = open(second);
    current.observe(user, '12345', '一起摄影', next);
    current.observe(user, '11111', '冒名摄影', next + 10);
    current.observe(group, '22222', '晚饭吃蛋糕', next);
    assert.equal(data.size, 2);
    return {
      data,
      user: current.snapshot(user, next, next),
      group: current.snapshot(group, next, next),
      hint: current.hint(user, '摄影', next, next),
      topics: current.rankTopics(user, ['小鱼', '摄影'], next),
    };
  }
  const baseline = run(old, old);
  assert.deepEqual(run(old, growth), baseline);
  assert.deepEqual(run(growth, old), baseline);
  assert.deepEqual(run(growth, growth), baseline);
});

type HybridApi = typeof import('../core/memory/hybrid-recall.js');

test('4.9.10 hybrid recall rechecks visibility after an async embedding and bypasses closed storage', async () => {
  const before: HybridApi = await legacy('hybrid-recall');
  const after: HybridApi = await import(
    pathToFileURL(resolve(runtimeRoot, 'src/memory/hybrid-recall.js')).href
  );
  async function run(api: HybridApi) {
    let revision = 0,
      closed = false;
    const seen: number[] = [];
    const service = api.createHybridRecall({
      db: {
        prepare: () => ({ get: () => ({ localWrites: revision, externalVersion: 1 }) }),
        prepareCached: () => ({ all: () => [] }),
        exec() {},
      },
      dbPath: ':memory:',
      isClosed: () => closed,
      recall: () => {
        seen.push(revision);
        return revision === 0 ? [{ id: 1, content: 'archived during embedding' }] : [];
      },
      vectorRecall: {
        queryKey: () => 'key',
        getCachedQueryEmbedding: () => null,
        isPending: () => false,
        requestEmbedding: () =>
          new Promise<null>((resolve) => {
            setImmediate(() =>
              setImmediate(() =>
                setImmediate(() => {
                  revision++;
                  resolve(null);
                }),
              ),
            );
          }),
        normalizedVector: () => null,
        loadFactVectors: () => new Map(),
        scoreFact: () => 0,
        clear() {},
        invalidate: () => false,
      },
      isPrivateMemoryScope: () => false,
      buildOwnerInteropPlan() {
        throw Error('missing embedding should use lexical results');
      },
      getFactBm25DocKey: (row) => String(row.id),
      metrics: { historical: 0, scanFallbacks: 0 },
    });
    const opts = {
      query: '下次摄影去哪个公园',
      scope: 'qq:group:55555',
      includeNoInject: true,
      embedFn: () => null,
    };
    try {
      const results = await service.recallHybrid(opts);
      closed = true;
      assert.deepEqual(await service.recallHybrid(opts), []);
      assert.deepEqual(results, []);
      assert.deepEqual(seen, [0, 1]);
      return { seen, stats: service.getCoalescerStats() };
    } finally {
      service.stopHistoryScan();
    }
  }
  assert.deepEqual(await run(after), await run(before));
});

const originalCore = (name: string) => import(pathToFileURL(resolve('compat/src', name + '.js')).href);

test('4.9.10 BM25, hybrid and incremental MMR keep original scores and tie order', async () => {
  const original: typeof bm25 = await originalCore('bm25-search');
  const pool = Array.from({ length: 31 }, (_, i) => ({
    id: i + 1,
    content: [
      '星空摄影需要三脚架',
      '地铁车站附近有小猫',
      '小猫喜欢鱼干',
      'Hello photo 摄影',
      '拍照星空风景',
    ][i % 5]!,
    pinned: i % 11 === 0,
    updatedAt: 1700000000000 - i * 60000,
    importance: (i % 5) + 1,
  }));
  const run = (engine: typeof bm25) => {
    const getDocumentKey = (row: (typeof pool)[number]) => row;
    const ranks = ['哈哈哈', '星空摄影', '小猫', 'photo Hello', '车', '我喜欢星空'].map((queryText) => ({
      tokens: engine.tokenizeDetailed(queryText),
      gate: engine.passesMemoryQueryGate(queryText),
      bm25: engine.rankByBm25(pool, queryText, { getDocumentKey }),
      picked: engine.selectHybridMemories(pool, {
        queryText,
        getDocumentKey,
        chitchatGate: true,
        skipRecencyFillOnNonEmptyQuery: true,
      }),
    }));
    const lists = [
      { items: pool },
      { items: pool.toReversed(), weight: 0.8 },
      { items: pool.filter((row) => row.pinned) },
    ];
    const fused = [0, 0.2, 0.72, 1].map((mmrLambda) =>
      engine.fuseRrfAndMmr(lists, {
        limit: 13,
        mmrLambda,
        getDocumentKey,
        getDecay: (r) => (r.id % 4 === 0 ? 0 : Math.min(1, r.importance / 3)),
      }),
    );
    return { ranks, fused };
  };
  assert.deepEqual(run(bm25), run(original));
  pool[0]!.content = '修改缓存过的文档内容';
  assert.deepEqual(run(bm25), run(original));
});

test('4.9.10 private summaries restrict unrelated groups, private sessions and other speakers', async () => {
  const original: typeof bm25 = await originalCore('bm25-search');
  const options = {
    privateKey: 'qq:private:12345',
    nowMs: 1700000000000,
    groupEntries: [
      {
        key: 'qq:group:70000',
        state: {
          recentMessages: [
            { userId: 12345, text: '群里拍照' },
            { isSelf: true, text: '猫猫回复' },
            { userId: 55555, text: '其他人发言' },
          ],
        },
      },
      { key: 'wechat:group:80000', state: { recentMessages: [{ userId: 55555, text: '其他群发言' }] } },
    ],
    privateEntries: [{ key: 'desktop:pet', state: { recentMessages: [{ text: '仅主人可见' }] } }],
  };
  for (const isOwner of [false, true]) {
    const result = bm25.buildPrivateCrossGroupMemory({ ...options, isOwner });
    assert.equal(result, original.buildPrivateCrossGroupMemory({ ...options, isOwner }));
    assert.match(result, /群里拍照/);
    if (!isOwner) assert.doesNotMatch(result, /其他人发言|其他群发言|仅主人可见/);
  }
});

test('4.9.10 dates, memories, promises and injection TTL boundaries', async () => {
  const original: typeof cat = await originalCore('cat-memory-v20');
  const now = Date.UTC(2026, 11, 27, 16, 30);
  function run(api: typeof cat) {
    const tracker = api.createRecentInjectionTracker({ ttlMs: 200 });
    const row = { id: 1, updated_at: now };
    tracker.markInjected('qq:private:1', [row], now);
    return {
      due: ['下周日', '明早八点半', '明天晚上七点', '半小时后', '三十分钟后'].map((value) =>
        api.parseRelativeDueAt(value, now),
      ),
      self: api.extractSelfFactsFromReply('我喜欢吃小鱼干，我讨厌香菜。'),
      commitments: api.extractPromisesFromText('提醒我明天晚上七点拍照', { nowMs: now }),
      hooks: api.buildFactHooks('我养了一只布偶猫', '小猫,布偶猫,小猫'),
      grounded: api.groundSleepFact('我养了三只猫', [{ text: '我养了三只猫', createdAt: now }]),
      suppression: [
        tracker.isRecentlyInjected('qq:private:1', row, now + 200),
        tracker.isRecentlyInjected('qq:private:1', { ...row, updated_at: now + 1 }, now + 200),
        tracker.isRecentlyInjected('qq:private:1', row, now + 201),
      ],
    };
  }
  assert.deepEqual(run(cat), run(original));
});

test('4.9.10 sensitive text filters keep model labels and ordinary chat separate', async () => {
  const original: typeof sensitive = await originalCore('sensitive');
  for (const input of [
    '模型/示例:local',
    '晚饭吃什么',
    '密码是什么呀',
    '/home/example/sample.txt',
    'ｈｅｌｌｏ',
    'ＡＢＣ\u200b１２３',
  ]) {
    assert.equal(sensitive.SENSITIVE_RE.test(input), original.SENSITIVE_RE.test(input));
    assert.deepEqual(sensitive.sensitiveTextForms(input), original.sensitiveTextForms(input));
    assert.equal(sensitive.safeModelLabel(input), original.safeModelLabel(input));
  }
});

test('4.9.10 SQLite memory facts preserve search, visibility, pinning and no-inject rules', async () => {
  const source: typeof schema = await legacy('schema-and-migrations');
  const prior: typeof lexical = await legacy('lexical-recall');
  const db = new DatabaseSync(':memory:');
  try {
    source.initSqliteMemorySchema(db);
    const nowMs = 1700000000000;
    const scope = 'qq:group:12345';
    const insert = db.prepare(
      'INSERT INTO memory_facts(scope,content,importance,visibility,no_inject,archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    );
    insert.run(scope, '星空摄影', 3, 'public', 0, 0, nowMs, nowMs);
    insert.run(scope, '置顶记忆', 5, 'public', 0, 0, nowMs, nowMs);
    insert.run(scope, '星空摄影私聊', 5, 'dm', 0, 0, nowMs, nowMs);
    insert.run(scope, '星空摄影手动', 4, 'public', 1, 0, nowMs, nowMs);
    insert.run(scope, '星空摄影归档', 4, 'public', 0, 1, nowMs, nowMs);
    insert.run('qq:group:55555', '星空摄影另一个群', 5, 'public', 0, 0, nowMs, nowMs);
    const scopeApi = createRecallScope({
      expandQqCompatibleScopes: (s) => [s],
      findIdentityLink: () => null,
      buildClusterWhereSql,
      resolveOwnerQq: () => '',
      resolveOwnerWechatId: () => '',
    });
    function checkRow(row: Record<string, unknown>) {
      const { id, scope, importance, content } = row;
      if (
        typeof id !== 'number' ||
        typeof scope !== 'string' ||
        typeof importance !== 'number' ||
        typeof content !== 'string'
      )
        throw Error('invalid fact');
      return {
        ...row,
        id,
        scope,
        importance,
        content,
        created_at: Number(row.created_at),
        updated_at: Number(row.updated_at),
        quote: String(row.quote),
        hooks: String(row.hooks),
        visibility: String(row.visibility),
      };
    }
    function run(api: typeof lexical) {
      const engine = api.createLexicalRecall({
        ...scopeApi,
        isClosed: () => false,
        db: {
          prepare(sql) {
            const stmt = db.prepare(sql);
            return {
              all: (...args) => stmt.all(...args).map(checkRow),
              get: (...args) => {
                const hit = stmt.get(...args);
                return hit && checkRow(hit);
              },
            };
          },
        },
        getWordGraph: () => null,
        checkHasSupersededFacts: () => false,
        DEFAULT_EXPLICIT_LOOKUP_MIN_EVIDENCE_C: 0,
        DEFAULT_AUTO_INJECT_MIN_EVIDENCE_C: 0,
      });
      const query = '星空摄影';
      const opts = { scope, query, nowMs };
      try {
        return {
          normal: engine.recall(opts),
          greeting: engine.recall({ ...opts, query: '哈哈哈' }),
          manual: engine.recall({ ...opts, includeNoInject: true }),
          noQuery: engine.recall({ ...opts, query: '' }),
        };
      } finally {
        engine.clearRecallCaches();
      }
    }
    const current = run(lexical);
    assert.deepEqual(current, run(prior));
    assert.deepEqual(
      current.greeting.map((r) => r.id),
      [2],
    );
    assert.deepEqual(current.normal.map((r) => r.id).sort(), [1, 2]);
    assert.ok(current.manual.some((r) => r.id === 4));
  } finally {
    db.close();
  }
});

test('4.9.10 member events, alias extraction and bot speculation filtering', async () => {
  const prior: typeof heuristics = await legacy('text-and-member-heuristics');
  const input = [
    { text: '我喜欢摄影，也喜欢小猫', userId: 12345, createdAt: 1700000000000 },
    { text: '大家都叫我圣哥', userId: 12345, createdAt: 1700003600000 },
  ];
  const context = [
    { text: '圣哥，来拍照吗？', isSelf: true },
    { text: '我猜你在家', is_self: 1 },
    { text: '圣哥等一下', userId: 55555 },
  ];
  function run(api: typeof heuristics) {
    const ownTexts = input.map((it) => it.text);
    return {
      facts: api.extractMemberFactsFromTexts(ownTexts),
      events: api.filterEventsWithAntiFeedbackFirewall([...input, ...context]),
      stats: api.computeMemberBehaviorStats({ ownEvents: input, contextEvents: context, uid: 12345 }),
      tags: api.extractInterestTagsFromTexts(ownTexts),
      aliases: api.extractMemberAliasesFromContext({
        nickname: '【圣子喵喵】',
        ownTexts,
        contextEvents: context,
      }),
      sanitize: api.sanitizeDisplayName('新\u200b用户\n名字'),
    };
  }
  assert.deepEqual(run(heuristics), run(prior));
});

test('4.9.10 heart mood, cross-day diary, dream and opt-out remain deterministic', async () => {
  const prior: typeof emotion = await legacy('hakimi-heart-engine');
  function run(api: typeof emotion) {
    const start = Date.UTC(2026, 10, 19, 14),
      next = start + 86400000;
    const state = api.fresh(start);
    api.observe(state, '下次一起摄影，今天真开心', start);
    api.observe(state, '晚安', start + 60000);
    api.advance(state, start + 36000000);
    api.observe(state, '下次一起摄影', next);
    const wake = api.beforeWake(state, { unreadCount: 1, recentUserText: '去哪里摄影' }, next + 10000);
    const before = structuredClone(api.view(state, next + 11000));
    api.revoke(state, '摄影', next + 12000);
    const later = api.view(state, next + 13000);
    return { wake, before, later, state };
  }
  assert.deepEqual(run(emotion), run(prior));
});

test('4.9.10 heart sessions migrate from MOD, survive downgrade and stay erased after pending flush', async (t) => {
  const prior: typeof heart = await legacy('hakimi-heart-core');
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-v5-memory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sessionKey = 'qq:private:12345',
    nowMs = 1700000000000;
  const args = { sessionKey, isOwner: true, nowMs };
  const original = prior.createBuiltinHakimiHeart({ stateDir: resolve(root, 'original') });
  original.handleCommand({ ...args, args: '开启' });
  original.observeMessage({ sessionKey, text: '下次一起摄影', nowMs });
  await original.flush();
  const legacyModDataFile = resolve(root, 'heart-v1.json');
  const archive: { sessions: Record<string, unknown> } = JSON.parse(
    readFileSync(original.dataFile, 'utf8'),
  );
  writeFileSync(legacyModDataFile, JSON.stringify(archive.sessions));
  const stateDir = resolve(root, 'migrated');
  const imported = heart.createBuiltinHakimiHeart({ stateDir, legacyModDataFile });
  assert.deepEqual(imported.getUiSnapshot({ nowMs }), original.getUiSnapshot({ nowMs }));
  imported.handleCommand({ ...args, args: '免打扰 21-8' });
  const reopened = prior.createBuiltinHakimiHeart({ stateDir });
  assert.deepEqual(reopened.getUiSnapshot({ nowMs }), imported.getUiSnapshot({ nowMs }));
  imported.observeMessage({ sessionKey, text: '下次一起看星星', nowMs });
  const writing = imported.flush();
  imported.handleCommand({ ...args, args: '清空 确认' });
  await writing;
  assert.equal(prior.createBuiltinHakimiHeart({ stateDir }).getUiSnapshot({ nowMs }).activeCount, 0);
  assert.equal(
    heart.createBuiltinHakimiHeart({ stateDir, legacyModDataFile }).getUiSnapshot({ nowMs }).activeCount,
    0,
  );
});

test('4.9.10 lunar month boundaries, leap years and festival countdowns', async () => {
  const prior: typeof lunar = await originalCore('lunar-days');
  for (let year = lunar.LUNAR_FIRST_YEAR; year <= lunar.LUNAR_LAST_YEAR; year++) {
    const months = prior.getLunarMonthsOfYear(year);
    assert.deepEqual(lunar.getLunarMonthsOfYear(year), months);
    for (const { month, isLeap } of months) {
      const day = prior.lunarToSolar(year, month, 1, isLeap);
      assert.deepEqual(lunar.lunarToSolar(year, month, 1, isLeap), day);
      if (day)
        assert.deepEqual(
          lunar.solarToLunar(day.year, day.month, day.day),
          prior.solarToLunar(day.year, day.month, day.day),
        );
    }
  }
  for (const now of [Date.UTC(2024, 1, 8), Date.UTC(2026, 11, 23), Date.UTC(2027, 0, 1)]) {
    assert.deepEqual(lunar.getUpcomingMajorFestival(now, 6), prior.getUpcomingMajorFestival(now, 6));
  }
});

test('4.9.10 word graph ranking and snapshot roundtrip', async () => {
  const prior: typeof graph = await originalCore('word-graph');
  const now = 1700000000000;
  const corpus = ['星空摄影', '夜景摄影星空', '星空摄影银河', '美食咖啡', '水族', '猫咪', '钢琴'].map(
    (text, id) => ({ id, text, ts: now + id * 86400000 }),
  );
  const vocab = new Set(['星空', '摄影', '银河', '夜景', '美食', '咖啡']);
  const old = new prior.WordGraph().build(corpus, vocab);
  const current = new graph.WordGraph().build(corpus, vocab);
  current.builtAt = old.builtAt = now;
  assert.ok(current.edges.size);
  assert.deepEqual(current.toSnapshot(), old.toSnapshot());
  const restored = graph.WordGraph.fromSnapshot(old.toSnapshot());
  assert.deepEqual(restored.expandQuery('星空'), old.expandQuery('星空'));
  restored.decay({ nowMs: now + 86400000 * 35 });
  old.decay({ nowMs: now + 86400000 * 35 });
  assert.deepEqual(restored.toSnapshot(), old.toSnapshot());
});

test('4.9.10 history pagination, promises and special days on QQ scope aliases', async () => {
  const prior: typeof history = await legacy('self-promises-and-history');
  const source: typeof schema = await legacy('schema-and-migrations');
  const nowMs = Date.UTC(2026, 11, 24, 8);
  function run(api: typeof history) {
    const db = new DatabaseSync(':memory:');
    try {
      source.initSqliteMemorySchema(db);
      const scope = 'qq:private:12345';
      const alias = 'private:12345';
      const insert = db.prepare('INSERT INTO raw_events(scope,user_id,text,created_at) VALUES (?,?,?,?)');
      for (const [i, sc] of [scope, alias, scope, alias, 'wechat:private:12345'].entries())
        insert.run(sc, '12345', '摄影星空 ' + i, nowMs + i);
      const service = api.createSelfPromisesAndHistoryMethods({
        ...createRecallScope({
          expandQqCompatibleScopes: (s) => [s],
          findIdentityLink: () => null,
          buildClusterWhereSql,
          resolveOwnerQq: () => '',
          resolveOwnerWechatId: () => '',
        }),
        db: {
          prepareCached<T>(sql: string) {
            const stmt = db.prepare(sql);
            return {
              all: (...args: (string | number)[]) => stmt.all(...args) as T[],
              get: (...args: (string | number)[]) => stmt.get(...args) as T | undefined,
              run: (...args: (string | number | null)[]) => stmt.run(...args),
            };
          },
        },
      });
      const first = service.addPromise({ scope, content: '下次一起摄影', dueAt: nowMs + 1000, nowMs });
      const merged = service.addPromise({
        scope: alias,
        content: '下次一起摄影',
        dueAt: nowMs + 2000,
        nowMs,
      });
      service.addSpecialDay({ scope: alias, title: '纪念日', year: 2020, month: 12, day: 25, nowMs });
      const page = service.listHistoryPage({ scope, limit: 2 });
      assert.deepEqual(
        page.items.map((r) => r.id),
        [3, 4],
      );
      return {
        first,
        merged,
        page,
        previous: service.listHistoryPage({ scope: alias, beforeId: 3 }),
        context: service.getHistoryContext({ scope, eventId: 2 }),
        search: service.searchHistory({ scope, query: '星空' }),
        promises: service.listPromises({ scope }),
        upcoming: service.listUpcomingSpecialDays({ scope, nowMs }),
      };
    } finally {
      db.close();
    }
  }
  assert.deepEqual(run(history), run(prior));
});

test('4.9.10 diary role, user and group isolation and outgoing tag removal', async () => {
  const prior: typeof diary = await legacy('role-bond-diary');
  const source: typeof schema = await legacy('schema-and-migrations');
  function run(api: typeof diary) {
    const db = new DatabaseSync(':memory:');
    try {
      source.initSqliteMemorySchema(db);
      const service = api.createRoleBondDiaryMethods({
        resolveOwnerQq: () => '12345',
        resolveOwnerWechatId: () => '99999',
        db: {
          prepareCached<T>(sql: string) {
            const stmt = db.prepare(sql);
            return {
              all: (...args: (string | number)[]) => stmt.all(...args) as T[],
              get: (...args: (string | number)[]) => stmt.get(...args) as T | undefined,
              run: (...args: (string | number | null)[]) => stmt.run(...args),
            };
          },
        },
      });
      const nowMs = 1700000000000;
      const raw = '晚安 [手账: 今天一起看了星星]【专属称呼：小星星】';
      const scope = 'qq:private:12345';
      const roleName = '日记测试';
      const tags = api.extractRoleBondDiaryTags(raw);
      service.applyRoleBondTagsForSession(scope, tags, { roleName, nowMs });
      const opts = { scope, roleName, isPrivate: true };
      const lines = service.buildRoleBondPromptLines(opts);
      assert.match(lines.join(' '), /小星星/);
      assert.deepEqual(service.buildRoleBondPromptLines({ ...opts, roleName: '另一个角色' }), []);
      assert.deepEqual(service.buildRoleBondPromptLines({ ...opts, scope: 'qq:private:77777' }), []);
      return {
        tags,
        lines,
        plain: api.stripRoleBondDiaryTags(raw),
        cross: service.buildRoleBondPromptLines({ ...opts, scope: 'wechat:private:99999' }),
        group: service.buildRoleBondPromptLines({ ...opts, isPrivate: false, scope: 'qq:group:11111' }),
      };
    } finally {
      db.close();
    }
  }
  assert.deepEqual(run(diary), run(prior));
});

test('4.9.10 affection thresholds, decay and model prompt', async () => {
  const prior: typeof affection = await originalCore('affection-system');
  const run = (api: typeof affection) =>
    [-30, -0.01, 0, 19.9, 20, 39.9, 40, 60, 80, 100].map((affinity) => ({
      stage: api.resolveAffectionStage(affinity),
      delta: api.computeDampedAffectionDelta({
        currentScore: affinity,
        rawDelta: -6,
        dailyNegativeCount: 4,
      }),
      inactivity: api.computeInactivityDecay({
        affinity,
        lastInteractionAt: 1700000000000,
        nowMs: 1702000000000,
      }),
      hint: api.formatMultiDimAffectionPrompt({
        affinity,
        trust: 20,
        intimacy: 30,
        milestones: [{ text: '一起摄影' }],
      }),
    }));
  assert.deepEqual(run(affection), run(prior));
});

test('4.9.10 prompt traces only count confirmed facts and suppress repeats after delivery', async () => {
  const prior: typeof prompt = await legacy('prompt-injection');
  function run(api: typeof prompt) {
    const scope = 'qq:group:88888',
      nowMs = 1700000000000;
    const metrics = { delivered: 0, quoted: 0, suppressed: 0, traceDrops: 0 };
    const identities = createIdentityLinkHelpers({
      resolveOwnerQq: () => '',
      resolveOwnerWechatId: () => '',
      sanitizeDisplayName: heuristics.sanitizeDisplayName,
      getAffCfg: () => ({}),
    });
    const tracker = cat.createRecentInjectionTracker();
    const service = api.createPromptInjectionMethods({
      ...identities,
      db: {
        exec() {
          throw Error('unexpected query');
        },
        prepareCached() {
          throw Error('unexpected query');
        },
      },
      getAffectionConfig: () => ({ enabled: false, injectPromptStyle: false }),
      resolveOwnerQq: () => '',
      resolveFirstOwnerAt: () => 0,
      buildClusterWhereSql,
      buildOwnerInteropPlan() {
        throw Error('unexpected interop');
      },
      prepareRecallStmt() {
        throw Error('unexpected query');
      },
      recall: () => [
        {
          id: 1,
          scope,
          importance: 3,
          updated_at: nowMs,
          created_at: nowMs,
          content: '群友喜欢摄影',
          visibility: 'public',
          quote: '一起摄影',
          hooks: '',
        },
      ],
      trackingScope: (s) => s,
      recentInjectionTracker: tracker,
      peerInjectionCooldown: new Map(),
      expandQqCompatibleScopes: (s) => [s],
      listSelfFacts: () => [],
      listPromises: () => [],
      listUpcomingSpecialDays: () => [],
      buildRoleBondPromptLines: () => [],
      profileHints: new Map(),
      metrics,
    });
    const delivery: { confirmMemory?: (prompt: string) => void } = {};
    const options = { scope, query: '星空摄影', nowMs, suppressRecentRepeats: true };
    const text = service.buildPromptInjection({ ...options, delivery });
    delivery.confirmMemory?.('trimmed');
    assert.equal(metrics.delivered, 0);
    delivery.confirmMemory?.(text);
    delivery.confirmMemory?.(text);
    assert.equal(metrics.delivered, 1);
    return { text, repeat: service.buildPromptInjection(options), metrics };
  }
  assert.deepEqual(run(prompt), run(prior));
});

function sqliteAdapter(db: DatabaseSync) {
  function prepare<T>(sql: string) {
    const stmt = db.prepare(sql);
    return {
      all: (...args: (string | number)[]) => stmt.all(...args) as T[],
      get: (...args: (string | number)[]) => stmt.get(...args) as T | undefined,
      run: (...args: (string | number | null)[]) => stmt.run(...args),
    };
  }
  return { exec: (sql: string) => db.exec(sql), prepareCached: prepare, prepare };
}

test('4.9.10 wiki versions, monotonic watermarks and discarded jobs during async replay', async () => {
  const prior: typeof wiki = await legacy('wiki-dlq-and-relations');
  const source: typeof schema = await legacy('schema-and-migrations');
  async function run(api: typeof wiki) {
    const db = new DatabaseSync(':memory:');
    try {
      source.initSqliteMemorySchema(db);
      const nowMs = 1700000000000,
        scope = 'qq:group:12345';
      const methods = api.createWikiDlqAndRelationMethods({
        db: sqliteAdapter(db),
        expandQqCompatibleScopes: (s) => [s],
        formatProfileScope,
        isPrivateProfileGroupId,
        safeParseJsonArray,
        addFact() {
          throw Error('discarded DLQ must never add facts');
        },
        archiveFact: () => false,
        consolidateMemberAsync: async () => ({ ok: false }),
      });
      const page = {
        scope,
        kind: 'group',
        wikiKey: 'group:12345',
        title: '摄影笔记',
        markdown: '初稿',
        nowMs,
      };
      methods.upsertWikiPageRow(page);
      methods.upsertWikiPageRow(page);
      methods.upsertWikiPageRow({ ...page, markdown: '星空摄影' });
      const latest = methods.getWikiPage(page.wikiKey);
      assert.equal(latest?.version, 2);
      methods.setWatermark(scope, { lastEventId: 4, lastEventTs: nowMs, nowMs });
      methods.setWatermark(scope, { lastEventId: 2, lastEventTs: nowMs - 10, nowMs });
      assert.equal(methods.getWatermark(scope)?.lastEventId, 4);
      const job = methods.enqueueDlq({ scope, payload: { events: [{ text: '星空摄影' }] }, nowMs });
      assert.ok(job.id);
      const result = await methods.replayDlqItem(job.id, {
        nowMs,
        llmConsolidate: async () => {
          methods.discardDlqItem(job.id!, nowMs);
          return { summary: '不应提交', facts: [{ content: '星空摄影' }] };
        },
      });
      assert.equal(result.discarded, true);
      return {
        result,
        latest,
        stats: methods.getDlqStats(),
        watermark: methods.getWatermark(scope),
        group: methods.getGroupMemory(scope),
      };
    } finally {
      db.close();
    }
  }
  assert.deepEqual(await run(wiki), await run(prior));
});

test('4.9.10 social backfill honors deletion barriers on an empty database', async () => {
  const prior: typeof stars = await legacy('star-map-and-backfill');
  const source: typeof schema = await legacy('schema-and-migrations');
  function run(api: typeof stars) {
    const db = new DatabaseSync(':memory:');
    try {
      source.initSqliteMemorySchema(db);
      db.prepare('INSERT INTO profile_deletion_barriers(group_id,user_id,deleted_at) VALUES(?,?,?)').run(
        '98765',
        '12345',
        1700000000000,
      );
      const events: string[] = [];
      const result = api.runBackfillFromSocialV2(
        {
          db: sqliteAdapter(db),
          isClosed: () => false,
          getAffCfg: () => ({ enabled: false, passiveWarmupCap: 0 }),
          stmtUpsertActivity: { run() {} },
          recordEvent(ev) {
            events.push(ev.text);
          },
          upsertProfile: () => true,
          addFact: () => ({ ok: true }),
          runSleepConsolidation() {},
        },
        {
          'qq:group:98765': {
            recentMessages: [
              { userId: '12345', text: '已删除' },
              { userId: '88888', text: '保留' },
            ],
          },
        },
      );
      assert.deepEqual(events, ['保留']);
      return { events, result };
    } finally {
      db.close();
    }
  }
  assert.deepEqual(run(stars), run(prior));
});

test('4.9.10 sleep merges duplicate facts without crossing owners and rejects results for deleted profiles', async () => {
  const prior: typeof profiles = await legacy('affection-and-profiles');
  const priorSleep: typeof sleep = await legacy('sleep-consolidation');
  const source: typeof schema = await legacy('schema-and-migrations');
  async function run(profileApi: typeof profiles, sleepApi: typeof sleep) {
    const db = new DatabaseSync(':memory:');
    try {
      source.initSqliteMemorySchema(db);
      const nowMs = 1700000000000,
        scope = 'qq:group:12345',
        groupId = '12345',
        userId = '88888';
      const sql = sqliteAdapter(db);
      const identities = createIdentityLinkHelpers({
        resolveOwnerQq: () => '',
        resolveOwnerWechatId: () => '',
        sanitizeDisplayName: heuristics.sanitizeDisplayName,
        getAffCfg: () => ({}),
      });
      const shared = {
        ...identities,
        db: sql,
        isClosed: () => false,
        isPrivateProfileGroupId,
        isWechatGroupId,
        formatProfileScope,
        buildClusterWhereSql,
        safeParseJsonArray: (raw: string | undefined, max: number) =>
          safeParseJsonArray(raw ?? null, max).filter((v): v is string => typeof v === 'string'),
        writeAudit() {},
      };
      const member = profileApi.createAffectionAndProfileMethods({
        ...shared,
        getAffectionConfig: () => affection.normalizeAffectionConfig(),
        syncUserAffectionRows() {},
      });
      const memberOpts = { groupId, userId, nickname: '测试用户', nowMs };
      member.upsertProfile({ ...memberOpts, summary: '摄影爱好者', tags: ['摄影'], affinity: 18 });
      const applied = member.applyAffectionDelta({ ...memberOpts, delta: 4, reason: '摄影' });
      const before = member.listProfiles({ groupId });
      assert.equal(before.length, 1);
      const insert = db.prepare(
        'INSERT INTO memory_facts(scope,content,owner_uid,created_at,updated_at) VALUES (?,?,?,?,?)',
      );
      for (const id of [userId, userId, '99999']) insert.run(scope, '喜欢星空摄影', id, nowMs, nowMs);
      const svc = sleepApi.createSleepConsolidationMethods({
        ...shared,
        ...member,
        markHasSupersededFacts() {},
        prepareCached: sql.prepareCached,
        stmtInsertFact: {
          run() {
            throw Error('unexpected fact');
          },
        },
        upsertMemoryFactSegFts() {},
        syncOwnerFirstEraFactsInTx() {},
        rebuildWordGraphForScope: () => null,
        expandQqCompatibleScopes: (s = '') => [s],
        maybeRecordConflict: () => 0,
        addFact() {
          throw Error('cannot commit a stale record');
        },
        syncMissingEmbeddings: async () => ({ embedded: 0 }),
        prepareRecallStmt: sql.prepareCached,
        flushTraces() {},
        upsertWikiPageRow: () => false,
        synthesizeWikiPagesInTx: () => 0,
        enqueueDlq: () => ({ ok: false }),
        getWikiPage: () => null,
        rebuildWikiPages: () => 0,
        getWatermark: () => null,
        setWatermark: () => false,
        upsertRelation: () => ({ ok: false }),
        saveGroupMemory: () => false,
        log() {},
        getEpisodes: () => ({ consolidate() {} }),
      });
      const consolidated = svc.runSleepConsolidation({ nowMs });
      assert.equal(consolidated.mergedFacts, 1);
      const facts = db.prepare('SELECT owner_uid,hits FROM memory_facts ORDER BY id').all();
      assert.equal(facts.length, 2);
      db.prepare('INSERT INTO raw_events(scope,group_id,user_id,text,created_at) VALUES(?,?,?,?,?)').run(
        scope,
        groupId,
        userId,
        '我喜欢星空摄影',
        nowMs,
      );
      let invoked = false;
      const stale = await svc.consolidateMemberAsync({
        ...memberOpts,
        llmConsolidate: async () => {
          invoked = true;
          member.deleteProfile({ groupId, userId });
          return { summary: '删除后不得写入' };
        },
      });
      assert.ok(invoked);
      assert.equal(stale.ok, false);
      assert.equal(member.listProfiles({ groupId }).length, 0);
      return { applied, before, consolidated, facts, stale };
    } finally {
      db.close();
    }
  }
  assert.deepEqual(await run(profiles, sleep), await run(prior, priorSleep));
});

test('4.9.10 and 5.0 reopen each other’s SQLite files and preserve private scopes, facts and diary rows', async (t) => {
  type Engine = typeof import('../core/memory-sqlite.js');
  const previous: Engine = await originalCore('memory-sqlite');
  const next: Engine = await import(pathToFileURL(resolve(runtimeRoot, 'src/memory-sqlite.js')).href);
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-v5-roundtrip-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scope = 'qq:private:12345',
    ownerUid = '12345',
    roleName = '互读测试';
  const nowMs = Date.UTC(2026, 11, 27, 8, 0);
  const query = { scope, ownerUid, includeDm: true, includeNoInject: true, query: '星空摄影', nowMs };
  const diary = { scope, roleName, nowMs };
  function run(name: string, first: Engine, second: Engine) {
    const settings = { stateDir: resolve(root, name), getOwnerQq: () => ownerUid };
    const db = first.createSqliteMemoryEngine(settings);
    try {
      db.recordEvent({ scope, userId: ownerUid, text: '明天去公园拍照', ts: nowMs });
      const fact = db.addFact({
        scope,
        ownerUid,
        content: '主人喜欢星空摄影',
        factKey: '摄影.兴趣',
        importance: 5,
        nowMs,
      });
      assert.equal(fact.ok, true);
      db.addRoleDiaryEntry({ ...diary, entry: '第一次一起拍照' });
      db.addPromise({ scope, ownerUid, content: '明天一起看星星', dueAt: nowMs + 86400000, nowMs });
    } finally {
      db.close();
    }
    const upgraded = second.createSqliteMemoryEngine(settings);
    try {
      const hit = upgraded.recall(query).find((r) => r.content === '主人喜欢星空摄影');
      assert.ok(hit);
      assert.equal(hit.visibility, 'dm');
      assert.equal(
        upgraded.updateFact({ id: hit.id, content: '主人喜欢在海边星空摄影', nowMs: nowMs + 3600000 }).ok,
        true,
      );
      assert.ok(upgraded.listRoleDiaries(diary).some((d) => d.entry === '第一次一起拍照'));
      upgraded.addRoleDiaryEntry({ ...diary, entry: '第二次一起拍照', nowMs: nowMs + 3600000 });
    } finally {
      upgraded.close();
    }
    const reopened = first.createSqliteMemoryEngine(settings);
    try {
      const content = reopened.recall(query).map((r) => r.content);
      assert.ok(content.includes('主人喜欢在海边星空摄影'));
      assert.equal(reopened.recall({ scope: 'qq:group:88888', query: '星空摄影', nowMs }).length, 0);
      const entries = reopened.listRoleDiaries(diary).map((d) => d.entry);
      assert.equal(entries.length, 2);
      return {
        content,
        entries,
        promises: reopened.listPromises({ scope, ownerUid }).map((p) => p.content),
        history: reopened.listHistoryPage({ scope }).items.map((r) => r.text),
        schema: reopened.getSchemaVersion(),
      };
    } finally {
      reopened.close();
    }
  }
  const baseline = run('v4', previous, previous);
  assert.deepEqual(run('upgrade', previous, next), baseline);
  assert.deepEqual(run('downgrade', next, previous), baseline);
});

test('4.9.10 shared memories preserve visibility, legacy Qzone classification and bridge index', async (t) => {
  const prior: typeof shared = await originalCore('shared-memory');
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-shared-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const filePath = resolve(root, 'shared.json');
  const owner = {
    id: 'sm_12345678',
    visibility: 'owner',
    source: 'desktop',
    content: '私密行程',
    pinned: true,
    createdAt: 1,
    updatedAt: 1,
    category: 'note',
  };
  const publicRow = {
    ...owner,
    id: 'sm_87654321',
    visibility: 'public',
    source: 'qzone_plaza',
    category: 'group_fun',
    content: '周末去公园散步',
  };
  writeFileSync(filePath, '\uFEFF' + JSON.stringify([owner, publicRow]));
  const old = prior.createSharedMemoryStore({ filePath });
  const now = shared.createSharedMemoryStore({ filePath });
  for (const canReadOwner of [true, false]) {
    assert.deepEqual(now.query({ canReadOwner }), old.query({ canReadOwner }));
    const options = { isOwnerSession: canReadOwner, isGroupSession: !canReadOwner };
    assert.equal(now.buildPromptInjection(options), old.buildPromptInjection(options));
  }
  assert.doesNotMatch(now.buildPromptInjection({ isGroupSession: true }), /私密行程/);
  assert.throws(() => now.updateById(owner.id, { content: '修改' }), /无权/);
  assert.throws(() => now.updateById(publicRow.id, { content: '修改' }), /空间见闻/);
  now.updateById(owner.id, { content: '新行程' }, { canWriteOwner: true });
  assert.deepEqual(
    prior.createSharedMemoryStore({ filePath }).query({ canReadOwner: true }),
    now.query({ canReadOwner: true }),
  );
  const downgraded = JSON.parse(readFileSync(filePath, 'utf8')) as { entries: (typeof owner)[] };
  for (const entry of downgraded.entries) entry.category = 'note';
  writeFileSync(filePath, JSON.stringify(downgraded.entries));
  assert.deepEqual(
    shared.createSharedMemoryStore({ filePath }).query({ category: 'qzone' }),
    now.query({ category: 'qzone' }),
  );
});

type Semantics = typeof import('../core/semantic-backend.js');
async function semanticModules(): Promise<[Semantics, Semantics]> {
  return [
    await originalCore('semantic-backend'),
    await import(pathToFileURL(resolve(runtimeRoot, 'src/semantic-backend.js')).href),
  ];
}

test('4.9.10 semantic vectors, configuration and JSON parsing retain exact behavior', async () => {
  const [prior, now] = await semanticModules();
  for (const text of ['', '晚安 🐱！\n晚上好', '哈基米 QQ test+ABC_12 café'])
    for (const dim of [1, 56, 256, 1200]) {
      assert.deepEqual(
        now.computeLocalSemanticVector(text, dim),
        prior.computeLocalSemanticVector(text, dim),
      );
    }
  for (const key of ['键盘.设备.青轴', '居住/城市=上海', '兴趣 爱好', '「喜好·运动」']) {
    assert.equal(now.sanitizeCanonicalFactKey(key), prior.sanitizeCanonicalFactKey(key));
  }
  for (const input of ['前缀 {"a":1} 后缀', '```json\n{"key":true}\n```']) {
    assert.deepEqual(now.parseStrictJsonObject(input), prior.parseStrictJsonObject(input));
  }
  assert.throws(() => now.parseStrictJsonObject('[]'), SyntaxError);
  const id = '11111111-aaaa-aaaa-aaaa-111111111111';
  const config = {
    enabled: true,
    backend: 'openai-compatible',
    openaiChatModel: 'model',
    openaiApiKey: 'test-key',
    embeddingApiKey: 'vector-key',
    wakeEmbedTimeoutMs: 123456,
    openaiFallbacks: [
      { id, baseUrl: 'https://example.invalid', model: 'fallback', apiKey: 'fallback-key' },
    ],
  };
  const saved = now.normalizeSemanticAuxConfig(config);
  assert.deepEqual(saved, prior.normalizeSemanticAuxConfig(config));
  const masked = now.maskSemanticAuxConfig(saved);
  assert.deepEqual(masked, prior.maskSemanticAuxConfig(saved));
  assert.doesNotMatch(JSON.stringify(masked), /test-key|fallback-key|vector-key/);
  const changed = { openaiFallbacks: [{ id, baseUrl: 'https://other.invalid', model: 'fallback' }] };
  assert.equal(now.normalizeSemanticAuxConfig(changed, saved).openaiFallbacks[0]?.apiKey, '');
});

test('semantic clients preserve fallback, thinking retry, Ollama payloads and memory profile rules offline', async () => {
  const [prior, now] = await semanticModules();
  async function sample(lib: Semantics) {
    const calls: unknown[] = [];
    const cfg = {
      enabled: true,
      backend: 'openai-compatible',
      openaiChatModel: 'test',
      openaiBaseUrl: 'https://example.invalid',
      disableThinking: true,
      disableThinkingScope: 'all',
      openaiFallbacks: [
        {
          id: '11111111-aaaa-aaaa-aaaa-111111111111',
          baseUrl: 'https://backup.invalid',
          model: 'fallback',
        },
      ],
    };
    const client = lib.createSemanticAuxClient({
      getConfig: () => cfg,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)), redirect: init?.redirect });
        if (calls.length === 1)
          return new Response('unknown parameter: enable_thinking', { status: 400 });
        if (calls.length === 2) return new Response('', { status: 503 });
        return Response.json({
          choices: [{ message: { content: '{"ok":true}' } }],
          embeddings: [[3, 4]],
        });
      },
    });
    const result = await client.chatJson({ userPrompt: '你好' });
    assert.equal(calls.length, 3);
    const vectors = [];
    for (const path of ['/api/embeddings', '/api/embed', '/v1']) {
      vectors.push(
        await client.embedText('你好', {
          configOverride: {
            embeddingBackend: 'openai-compatible',
            embeddingBaseUrl: 'https://example.invalid' + path,
          },
        }),
      );
    }
    const local = lib.createSemanticAuxClient({
      antigravityChatFn: async () =>
        JSON.stringify({
          facts: [
            {
              content: '群友喜欢爬山',
              category: '兴趣',
              importance: 8,
              ownerUid: '54321',
              hooks: ['户外', '山'],
            },
          ],
          delta: 99,
          confidence: 3,
          speak: true,
        }),
    });
    const events = [{ userId: '12345', text: '今天一起爬山吗' }];
    return {
      calls,
      result,
      vectors,
      events: await local.consolidateEventsWithLlm({ events }),
      profile: await local.consolidateMemberProfileWithLlm({ dialogueEvents: events }),
      judgment: await local.judgeSilenceWithLlm({ recentMessages: events }),
      affection: await local.evaluateAffectionWithLlm({ dialogueEvents: events }),
    };
  }
  assert.deepEqual(await sample(now), await sample(prior));
});

import * as silence from '../core/silence-judge.js';
import * as lore from '../core/lorebook.js';

test('silence judge preserves direct wakes, model reviews, stale decisions and counters', async () => {
  const prior: typeof silence = await originalCore('silence-judge');
  async function exercise(module: typeof silence) {
    const judge = module.createSilenceJudge({ mode: 'active', judgeDriver: 'llm-all' });
    const results = [];
    for (const text of [
      '哈哈',
      '嗯',
      '谁知道怎么办',
      '不知道能不能',
      '我还在吃饭呢',
      '你帮我看下这个问题',
      '他问了句在吗',
      '明天聚会大家觉得呢',
    ]) {
      results.push(judge.evaluate({ key: 'group:12345', text, nowMs: 123456 }));
    }
    for (const key of ['private:12345', 'qq:private:12345', 'wechat:private:12345', 'group:12345']) {
      results.push(
        await judge.evaluateAsync({
          key,
          text: '哈哈',
          nowMs: 123456,
          llmJudge: async () => ({ speak: true, confidence: 0.9, model: 'demo' }),
        }),
      );
    }
    const stats = judge.getStats();
    const late = judge.evaluateAsync({ text: '呵呵', llmJudge: async () => ({ speak: false }) });
    judge.resetStats();
    judge.updateConfig({ mode: 'off' });
    return { results, stats, late: await late, reset: judge.getStats() };
  }
  assert.deepEqual(await exercise(silence), await exercise(prior));
});

test('SillyTavern role cards and shared lore files retain recursive and sticky activation', async (t) => {
  const prior: typeof lore = await originalCore('lorebook');
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-lore-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entries = [
    { key: '春天', content: '{{char}}会看桃花', sticky: 2 },
    { key: '桃花', content: '春天的粉色花朵' },
    { constant: true, content: '这是常驻设定' },
  ];
  const card = {
    spec: 'chara_card_v3',
    data: {
      name: '杏子',
      description: '{{char}}喜欢花',
      mes_example: '<START>{{char}}: 你好 {{user}}',
      character_book: { entries },
    },
  };
  for (const data of [
    card,
    Buffer.from(JSON.stringify(card)),
    JSON.stringify(card),
    'data:application/json;base64,' + Buffer.from(JSON.stringify(card)).toString('base64'),
  ]) {
    const now = lore.readSillyTavernCard(data);
    const old = prior.readSillyTavernCard(data);
    assert.deepEqual(now, old);
    assert.ok(now && old);
    assert.equal(lore.convertCardToRoleMarkdown(now.card), prior.convertCardToRoleMarkdown(old.card));
  }
  const previous = prior.createLorebookManager({ stateDir: root });
  previous.saveEntriesForRole('杏子', entries);
  const current = lore.createLorebookManager({ stateDir: root });
  const run = (manager: typeof previous) => {
    const sessionState = {};
    return ['春天', '第一轮', '第二轮', '第三轮'].map((query) =>
      manager.buildPromptInjection({ sessionState, query, roleName: '杏子' }),
    );
  };
  assert.deepEqual(run(current), run(previous));
  current.saveEntriesForRole('杏子', [{ keys: ['小雨'], content: '带上伞' }], { merge: true });
  assert.deepEqual(
    prior.createLorebookManager({ stateDir: root }).loadEntriesForRole('杏子'),
    current.loadEntriesForRole('杏子'),
  );
});

import * as companion from '../core/companion-state.js';
import * as autonomy from '../core/autonomy-v20.js';

test('owner context isolates roles and waits for all delivered parts before ingesting', async () => {
  type Owner = typeof import('../core/owner-context.js');
  const before: Owner = await originalCore('owner-context');
  const after: Owner = await import(pathToFileURL(resolve(runtimeRoot, 'src/owner-context.js')).href);
  async function sample(module: Owner) {
    const key = 'private:12345';
    const saved = {
      providerScopeId: 'old',
      unread: [{ seq: 5, text: '晚安', time: 1000 }],
      recentMessages: [
        { seq: 3, text: '其他角色', scopeId: 'old' },
        { seq: 5, text: '晚安' },
      ],
    };
    const queries: unknown[] = [];
    const writes: unknown[] = [];
    const owner = module.createOwnerContext({
      provider: {
        provideContext(q) {
          queries.push(q);
          return {
            scopeId: 'new',
            persona: '温和',
            capture: true,
            revision: '1',
            memory: '片段</provider-memory>结束',
          };
        },
        onTurnCompleted(input) {
          writes.push(input);
        },
      },
      getCfg: () => ({ ownerQQ: '12345' }),
      getSelfUserId: () => 98765,
      isOwnerQqSessionKey: (k) => k === key,
      getSocialV2State: () => saved,
    });
    assert.deepEqual(await owner.prepareTurnForPrompt('group:12345'), { active: false, ok: true });
    const prepared = await owner.prepareTurnForPrompt(key, { wakeReason: 'direct' });
    assert.ok(prepared.active && prepared.ok);
    assert.equal(prepared.prevScopeId, 'old');
    const block = module.buildProviderMemoryBlock(prepared.context);
    const visible = owner.filterMessagesForScope(key, saved.recentMessages);
    assert.equal(visible.length, 1);
    owner.recordDeliveredText(key, '好的');
    owner.beginTailDelivery(key);
    owner.markTurnCompleted(key);
    await Promise.resolve();
    assert.equal(writes.length, 0);
    owner.recordDeliveredText(key, [' 晚安 ', '']);
    owner.finishTailDelivery(key);
    owner.finishTailDelivery(key);
    await Promise.resolve();
    assert.equal(writes.length, 1);
    owner.resetSession(key);
    return { queries, writes, block, visible, scope: owner.getActiveScopeId(key) };
  }
  assert.deepEqual(await sample(after), await sample(before));
});

test('autonomy history, wake gates and outbox transitions match 4.9.10', async () => {
  const prior: typeof autonomy = await originalCore('autonomy-v20');
  const nowTs = Date.UTC(2025, 4, 1, 20, 30);
  function sample(lib: typeof autonomy) {
    const history = lib.recordProactiveSentAttempt([{ ts: nowTs - 300000, replied: true }], {
      nowTs,
      category: '提醒',
    });
    const replied = lib.markProactiveRepliedOnIncoming(history, nowTs + 300000);
    const messages = [
      { id: 'thought1', title: '散步', status: 'thought', priority: 8 },
      { id: 'thought2', title: '睡觉', priority: 15 },
      { id: 'old', expiresAt: nowTs - 1, status: 'thought' },
    ];
    const dedup = lib.enqueueOutboxThought(messages, { nowTs, title: '散步', priority: 30 });
    const first = lib.claimNextOutboxThought(dedup, nowTs);
    const retry = lib.transitionOutboxThought(first.outbox, 'thought1', 'failed', {
      nowTs,
      error: '暂不可用',
    });
    const second = lib.claimNextOutboxThought(retry.outbox, nowTs);
    const failed = lib.transitionOutboxThought(second.outbox, 'thought1', 'failed', { nowTs });
    const gates = [
      { op: { lastFarewellAt: nowTs - 500 } },
      { candidateEvent: { category: 'busy_guard', recommendSilence: true } },
      { socialEnergy: 0.1 },
      { socialEnergy: 0.1, duePromises: [{}] },
    ].map((input) => lib.evaluateLocalZeroTokenProactiveGate({ ...input, nowTs }));
    return {
      history,
      replied,
      profile: lib.computeReceptivityProfile(replied, nowTs),
      dedup,
      first,
      retry,
      second,
      failed,
      gates,
    };
  }
  assert.deepEqual(sample(autonomy), sample(prior));
});

test('companion mood, transient states, sleep windows and activity persist across versions', async (t) => {
  const prior: typeof companion = await originalCore('companion-state');
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-companion-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const start = Date.UTC(2025, 4, 1, 15, 45);
  const options = { now: () => start, getConfig: () => ({ customSlotPools: { dawn: '休息|看书' } }) };
  const previous = prior.createCompanionStateManager({ ...options, stateDir: root });
  previous.recordChatInteraction({ scope: 'private:12345', userText: '我在加班' });
  previous.nudgeMood({ dValence: -30, dArousal: 15, reason: '测试' });
  const next = companion.createCompanionStateManager({ ...options, stateDir: root });
  assert.deepEqual(next.getSnapshot(), previous.getSnapshot());
  assert.deepEqual(
    next.getTransientUserState('private:12345'),
    previous.getTransientUserState('private:12345'),
  );
  next.recordRealActivity({ activity: '看电影' });
  const reopened = prior.createCompanionStateManager({ ...options, stateDir: root });
  for (const offset of [0, 15, 60, 240, 480, 720, 1440]) {
    const timestamp = start + offset * 60_000;
    const ctx = { sleepWindow: { sleepStartMin: 1395, sleepEndMin: 420 } };
    assert.deepEqual(next.getSnapshot(timestamp, ctx), reopened.getSnapshot(timestamp, ctx));
    assert.deepEqual(
      next.getTransientUserState('private:12345', timestamp),
      reopened.getTransientUserState('private:12345', timestamp),
    );
  }
});

import * as proactive from '../core/owner-proactive.js';
import * as enhancements from '../core/p2-enhancements.js';
import * as audit from '../core/prompt-audit.js';

test('legacy schedules, due promises and busy periods retain priority and prompt behavior', async () => {
  const old: typeof proactive = await originalCore('owner-proactive');
  const nowTs = Date.UTC(2026, 3, 14, 3, 0);
  const tier = (min: number, max: number) => ({ minMs: min * 60000, maxMs: max * 60000 });
  const schedule = {
    cooldownMs: 300000,
    tiers: { high: tier(20, 35), mid: tier(35, 60), low: tier(60, 90) },
    daytimeUnlockHours: 3,
    daytimeUnlockTier: 'mid',
    slots: ['mid', 'sleep', 'low', 'mid', 'mid', 'high'].map((tier, i) => ({
      tier,
      startHour: i * 4,
      endHour: i * 4 + 4,
    })),
  };
  const normalized = proactive.normalizeOwnerProactiveSchedule(schedule);
  assert.deepEqual(normalized, old.normalizeOwnerProactiveSchedule(schedule));
  assert.deepEqual(
    proactive.validateOwnerScheduleCoverage(normalized.slots),
    old.validateOwnerScheduleCoverage(normalized.slots),
  );
  const alarm = proactive.normalizeOwnerEventAlarm({
    id: 'a1',
    createdAt: nowTs,
    tier: 'high',
    title: '取快递',
    nagCount: 3,
  });
  assert.deepEqual(
    proactive.normalizeOwnerProactiveState({ eventAlarms: [alarm] }),
    old.normalizeOwnerProactiveState({ eventAlarms: [alarm] }),
  );
  assert.equal(
    proactive.buildOwnerAlarmPrompt({ nowTs, alarm }),
    old.buildOwnerAlarmPrompt({ nowTs, alarm }),
  );
  for (const additions of [
    {},
    { duePromises: [{ id: 7, content: '约好看电影' }] },
    { upcomingSpecialDays: [{ daysUntil: 0, title: '生日' }], recentMessages: [] },
  ]) {
    const input = {
      nowTs,
      schedule,
      recentMessages: [{ time: nowTs - 300000, text: '我在开会' }],
      ...additions,
    };
    assert.deepEqual(
      proactive.classifyOwnerProactiveEvent(input),
      old.classifyOwnerProactiveEvent(input),
    );
    assert.equal(proactive.buildOwnerProactivePrompt(input), old.buildOwnerProactivePrompt(input));
  }
});

test('prompt audit retains section sizes, bounded history and pricing estimates', async () => {
  const old: typeof audit = await originalCore('prompt-audit');
  function sample(lib: typeof audit) {
    const store = lib.createPromptAuditStore({ maxEntries: 2 });
    for (let i = 1; i <= 3; i++)
      store.record({
        key: 'group:' + i,
        sections: { role: '中文 English 🐱', sharedMemory: 300, sqliteMemory: '记忆'.repeat(i) },
        nowMs: i,
      });
    const auditReport = store.getReport();
    const savings = lib.estimatePreToggleSavings({
      auditReport,
      overrides: { silenceMode: 'active', dailyTurns: 15 },
    });
    return { auditReport, savings };
  }
  assert.deepEqual(sample(audit), sample(old));
});

test('sharing queue, caption permissions and normalized search results match 4.9.10 offline', async () => {
  const old: typeof enhancements = await originalCore('p2-enhancements');
  async function sample(lib: typeof enhancements) {
    const queue = lib.createBiliAutoShareQueue({ group: true });
    const input = { key: 'group:12345', isGroup: true, nowMs: 60000, bvid: 'BV0000' };
    const permit = queue.tryAcquire(input);
    assert.ok(permit.accepted);
    const blocked = queue.tryAcquire(input);
    permit.release();
    const duplicate = queue.tryAcquire({ ...input, nowMs: 100000 });
    const search = await lib.searchSearxng({
      query: '测试',
      baseUrl: 'https://example.invalid',
      fetchImpl: async () =>
        Response.json({
          results: [
            { url: 'https://example.invalid/page#one', title: 'title' },
            { url: 'https://example.invalid/page#two' },
          ],
        }),
    });
    const caption = lib.validateVoiceCaptionPair({
      text: '你好',
      translation: 'hello',
      hasTextPerm: false,
    });
    return { blocked, duplicate, search, caption };
  }
  assert.deepEqual(await sample(enhancements), await sample(old));
});

type Speedup = typeof import('../core/v2-hybrid-speedup.js');
async function speedupModules(): Promise<[Speedup, Speedup]> {
  return [
    await originalCore('v2-hybrid-speedup'),
    await import(pathToFileURL(resolve(runtimeRoot, 'src/v2-hybrid-speedup.js')).href),
  ];
}
test('fast reply parsing, streaming boundaries and host recall preserve 4.9.10 behavior', async () => {
  const [old, now] = await speedupModules();
  for (const text of [
    '<cat-reply seq="3" sticker="abc">你好 || 你今天怎么样？</cat-reply>',
    '<cat-poke target="12345"/>',
    '<cat-silent seq="0"/>',
    '<cat-reply seq="20">没有结束标签',
    '<cat-lookup type="slang" query="摸鱼"/>',
    '<cat-reply seq="7">今天天气真的很好！下楼去公园散散步吧！</cat-reply>',
  ]) {
    assert.deepEqual(now.parseV2FastEnvelope(text), old.parseV2FastEnvelope(text));
    for (let i = 1; i <= text.length; i++) {
      const prefix = text.slice(0, i);
      const options = { allowSentenceSplit: true, allowClosedShort: true };
      assert.deepEqual(
        now.extractStreamableFastReplyPrefix(prefix, options),
        old.extractStreamableFastReplyPrefix(prefix, options),
      );
    }
  }
  function sample(lib: Speedup) {
    const log: unknown[] = [];
    for (const key of ['group:12345', 'private:12345', 'desktop:pet']) {
      const lookup = lib.executeHostLookup({
        key,
        nowMs: 1710000000000,
        lookupEnv: { lookupType: 'memory', query: '旅行' },
        sqliteMemory: {
          recall(input) {
            log.push(input);
            return [{ id: 7, no_inject: true, content: '下周去旅行', category: '计划' }];
          },
          touchRecalledFacts(ids, opts) {
            log.push({ ids, opts });
          },
        },
      });
      log.push(lookup);
    }
    return log;
  }
  assert.deepEqual(sample(now), sample(old));
});
test('asynchronous state writer and rollover preserve latest snapshot and summary isolation', async (t) => {
  const modules = await speedupModules();
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-writer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = resolve(root, 'data.json');
  async function sample(lib: Speedup) {
    const writer = lib.createAsyncAtomicJsonWriter(path, { debounceMs: 60000 });
    writer.schedule(() => ({ version: 1 }));
    writer.schedule(() => ({ version: 2 }));
    await writer.flushAsync();
    const snapshot = readFileSync(path, 'utf8');
    assert.deepEqual(JSON.parse(snapshot), { version: 2 });
    const manager = lib.createElasticRolloverManager({
      summarizeFn: async () => '对话摘要',
      maxActiveGroupPool: 1,
    });
    const key = 'group:12345';
    const st = {
      recentMessages: [
        { seq: 1, text: '你好' },
        { seq: 2, text: '晚安' },
      ],
    };
    manager.touchGroupActivity(key, { isGroup: true });
    const evicted = manager.touchGroupActivity('group:67890', { isGroup: true });
    manager.maybeSchedulePreWash({ key, st, convTurns: 18 });
    await manager.waitForInFlight(key);
    const hit = manager.consumePreWashedSummary(key, st, { rotationEpoch: 0 });
    const fallback = manager.consumePreWashedSummary(key, st);
    return { snapshot, evicted, hit, fallback, pending: writer.isPending() };
  }
  assert.deepEqual(await sample(modules[1]), await sample(modules[0]));
});

import * as schedule from '../core/agy-daily-schedule.js';

test('daily schedule files survive cross-version edits, splitting slots and per-session overrides', async (t) => {
  const old: typeof schedule = await originalCore('agy-daily-schedule');
  const rootDir = mkdtempSync(resolve(tmpdir(), 'hakimi-schedule-'));
  t.after(() => rmSync(rootDir, { recursive: true, force: true }));
  const previous = old.createAgyDailySchedule({ rootDir });
  const date = '2026-12-01';
  const nowMs = Date.UTC(2026, 11, 1, 4);
  previous.saveDay(date, {
    date,
    dayTypeId: 'workday',
    slots: [{ start: '10:00', end: '14:00', activity: '看书' }],
  });
  previous.setSessionEnabled('group:12345', false);
  const current = schedule.createAgyDailySchedule({ rootDir });
  assert.equal(current.buildPromptInjection('group:12345', nowMs), '');
  assert.equal(
    current.buildPromptInjection('private:12345', nowMs),
    previous.buildPromptInjection('private:12345', nowMs),
  );
  current.adjustCurrentOrUpcoming({
    dateStr: date,
    start: '11:00',
    end: '13:00',
    nowMs,
    activity: '吃饭',
  });
  const reopened = old.createAgyDailySchedule({ rootDir });
  assert.deepEqual(
    reopened.getDay(date)?.slots.map((it) => it.activity),
    ['看书', '吃饭', '看书'],
  );
  assert.deepEqual(reopened.getDay(date)?.slots, current.getDay(date)?.slots);
});

test('desktop pet honors owner role alignment, cross-channel deduplication and plain replies', async () => {
  type Pet = typeof import('../core/desktop-pet.js');
  const old: Pet = await originalCore('desktop-pet');
  const current: Pet = await import(pathToFileURL(resolve(runtimeRoot, 'src/desktop-pet.js')).href);
  const socialV2 = {
    conversations: new Map([
      ['private:12345', { recentMessages: [{ ts: 100, text: 'QQ 近期话题' }] }],
      ['qq:private:12345', { recentMessages: [{ ts: 100, text: 'QQ 近期话题' }] }],
      ['wechat:private:abc', { recentMessages: [{ ts: 200, text: '另一个角色' }] }],
    ]),
  };
  const input = {
    socialV2,
    nowMs: 500,
    ownerQq: '12345',
    ownerWechatId: 'abc',
    resolveChannelPersona: (key: string) => (key.startsWith('wechat:') ? '其他' : '当前'),
  };
  assert.deepEqual(
    current.buildOwnerRecentCrossChannelDialog(input),
    old.buildOwnerRecentCrossChannelDialog(input),
  );
  assert.equal(current.buildOwnerRecentCrossChannelDialog(input).lines.length, 1);
  for (const msg of [
    '<cat-silent/>',
    '<cat-reply seq="4">你好 || [curious] 怎么了？</cat-reply>',
    '晚安啦',
  ]) {
    assert.deepEqual(current.parsePetReplyEmotion(msg), old.parsePetReplyEmotion(msg));
  }
});

test('desktop pet archive bytes, SHA-256 and managed asset inspection match 4.9.10', async (t) => {
  type Store = typeof import('../core/pet-art-store.js');
  const old: Store = await originalCore('pet-art-store');
  const current: Store = await import(pathToFileURL(resolve(runtimeRoot, 'src/pet-art-store.js')).href);
  const stateDir = mkdtempSync(resolve(tmpdir(), 'hakimi-art-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  for (const name of ['idle.webp', 'compact.webp'])
    writeFileSync(resolve(stateDir, name), 'test ' + name);
  assert.deepEqual(current.buildCrossPetArtTarGzSync(stateDir), old.buildCrossPetArtTarGzSync(stateDir));
  assert.deepEqual(
    current.inspectCrossPetArtPack(stateDir, { strictStateOnly: true }),
    old.inspectCrossPetArtPack(stateDir, { strictStateOnly: true }),
  );
});

import * as meme from '../core/meme-suspect.js';
test('meme detection preserves directed wake, sender exclusions and cross-message repetition', async () => {
  const old: typeof meme = await originalCore('meme-suspect');
  for (const message of [
    { text: '这是什么梗？' },
    { plain: '前方高能', atSelf: true },
    { text: '[系统通知] 前方高能' },
    { text: 'yyds', kind: 'trpg' },
    { text: '测试（csx）是什么梗？' },
  ]) {
    const input = {
      unreadMessages: [{ seq: 2, ...message }],
      recentMessages: [{ seq: 1, text: '前方高能' }],
      directedWake: true,
    };
    const hit = meme.detectSuspectedMeme(input);
    assert.deepEqual(hit, old.detectSuspectedMeme(input));
    assert.equal(meme.buildSuspectedMemeTurnHint(hit), old.buildSuspectedMemeTurnHint(hit));
    const list = [{ content: '前方高能' }];
    assert.equal(
      meme.hasConfirmedLocalSlangMatch(list, hit.plan),
      old.hasConfirmedLocalSlangMatch(hit.plan, list),
    );
  }
});
test('generated image metadata, requester scope and expiration match 4.9.10', async () => {
  type Preview = typeof import('../core/generated-preview.js');
  const before: Preview = await originalCore('generated-preview');
  const after: Preview = await import(pathToFileURL(resolve(runtimeRoot, 'src/generated-preview.js')).href);
  function sample(lib: Preview) {
    lib.clearGeneratedImageTasksForTest();
    const key = 'qq:group:12345';
    const task = lib.authorizeGeneratedImageTask({ key, requesterUserId: '11111', now: 100000 });
    assert.ok(task);
    lib.rememberGeneratedCallTask('sample', { taskId: task.id, requesterUserIds: ['11111'] }, 100001);
    const meta = lib.takeGeneratedCallTask('sample');
    const again = lib.takeGeneratedCallTask('sample');
    const results = [['11111'], ['22222'], []].flatMap((requesterUserIds) =>
      [110000, 900000].map((now) =>
        lib.verifyGeneratedImageResend({ key: 'group:12345', requesterUserIds, now }),
      ),
    );
    lib.clearGeneratedImageTasksForTest();
    return { task, meta, again, results };
  }
  assert.deepEqual(sample(after), sample(before));
});

import * as stickers from '../core/sticker-lib.js';

test('sticker store repairs quarantined scopes and preserves group isolation and disabled packs', async (t) => {
  const old: typeof stickers = await originalCore('sticker-lib');
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-stickers-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = resolve(root, 'stickers.json');
  const raw = [
    {
      id: 'qq123',
      source: 'qq',
      createdAt: 'a',
      updatedAt: 'b',
      noteScope: 'invalid:qq:group:12345',
      tags: ['test'],
      localNote: 'private',
    },
    { id: 'local:demo/face.png', source: 'manual', createdAt: 'a', updatedAt: 'b' },
  ];
  const content = '\uFEFF' + JSON.stringify(raw);
  writeFileSync(file, content);
  const expected = old.loadStickerStore(file);
  const migrated = readFileSync(file, 'utf8');
  writeFileSync(file, content);
  const actual = stickers.loadStickerStore(file);
  assert.equal(actual[0]?.noteScope, 'group:12345');
  assert.deepEqual(actual, expected);
  assert.equal(readFileSync(file, 'utf8'), migrated);
  assert.deepEqual(old.loadStickerStore(file), actual);
  for (const key of ['', 'group:12345', 'group:22222', 'wechat:group:12345']) {
    const view = stickers.stickerForScope(actual[0], key);
    assert.deepEqual(view, old.stickerForScope(expected[0], key));
    if (key !== 'group:12345') assert.notEqual(view?.localNote, 'private');
    const opts = { currentKey: key, disabledPacks: ['demo'] };
    assert.deepEqual(
      stickers.filterStickerEntries(actual, opts),
      old.filterStickerEntries(expected, opts),
    );
  }
  writeFileSync(file, '{invalid');
  assert.throws(() => stickers.loadStickerStore(file));
  assert.equal(readFileSync(file, 'utf8'), '{invalid');
});

test('sticker import, deduplication, auto-tagging and compressed archive bytes match 4.9.10', async (t) => {
  type Ops = typeof import('../core/sticker-ops.js');
  type Store = typeof import('../core/sticker-pack-store.js');
  const old: Ops = await originalCore('sticker-ops');
  const now: Ops = await import(pathToFileURL(resolve(runtimeRoot, 'src/sticker-ops.js')).href);
  const oldStore: Store = await originalCore('sticker-pack-store');
  const nowStore: Store = await import(pathToFileURL(resolve(runtimeRoot, 'src/sticker-pack-store.js')).href);
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-ops-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  assert.equal(now.computeImageDHashDetailed(png).pixelDecoded, true);
  const files = [
    { name: '开心_猫咪.png', buffer: png },
    { name: 'again', dataBase64: png.toString('base64') },
    { name: 'empty' },
    { name: 'bad', buffer: Buffer.from('text') },
  ];
  const prior = old.importStickerBatch({ files, pack: 'demo', userStickersDir: resolve(root, 'old') });
  const result = await now.importStickerBatchAsync({
    files,
    pack: 'demo',
    userStickersDir: resolve(root, 'new'),
  });
  assert.deepEqual(result, prior);
  assert.equal(result.importedCount, 1);
  const entries = [
    ...result.imported,
    { id: 'other', dhash: '0000000000000001' },
    { id: 'cry.gif', desc: '哭了', dhash: '0000000000000000' },
  ];
  assert.deepEqual(now.findDuplicateStickers(entries), old.findDuplicateStickers(entries));
  assert.deepEqual(
    await now.runStickerBatchAutoTag({ entries: structuredClone(entries) }),
    await old.runStickerBatchAutoTag({ entries: structuredClone(entries) }),
  );
  assert.deepEqual(
    nowStore.buildStickerPackTarGzSync(resolve(root, 'new/demo'), 'demo'),
    oldStore.buildStickerPackTarGzSync(resolve(root, 'old/demo'), 'demo'),
  );
});

test('BMP grayscale downsampling and 64-bit dHash preserve row orientation and bit order', async () => {
  type Decoder = typeof import('../core/image-dhash-decoder.js');
  type Ops = typeof import('../core/sticker-ops.js');
  const old: Decoder = await originalCore('image-dhash-decoder');
  const next: Decoder = await import(pathToFileURL(resolve(runtimeRoot, 'src/image-dhash-decoder.js')).href);
  const ops: Ops = await import(pathToFileURL(resolve(runtimeRoot, 'src/sticker-ops.js')).href);
  const oldOps: Ops = await originalCore('sticker-ops');
  const bmp = Buffer.alloc(54 + 8 * 28);
  bmp.write('BM');
  for (const [pos, value] of [
    [2, bmp.length],
    [10, 54],
    [14, 40],
    [18, 9],
    [22, 8],
  ] as const)
    bmp.writeUInt32LE(value, pos);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 9; x++) {
      const p = 54 + y * 28 + 3 * x;
      bmp.fill(y % 2 ? 255 - x * 22 : x * 22, p, p + 3);
    }
  const pixels = next.tryDecodePureJsTo9x8Gray(bmp);
  assert.ok(pixels);
  assert.deepEqual(pixels, old.tryDecodePureJsTo9x8Gray(bmp));
  const digest = ops.computeImageDHashDetailed(bmp);
  assert.equal(digest.pixelDecoded, true);
  assert.deepEqual(digest, oldOps.computeImageDHashDetailed(bmp));
  assert.deepEqual(await ops.computeImageDHashDetailedAsync(bmp), digest);
});

test('model and sticker media normalization preserves GIF conversion and long-image slicing', async () => {
  type Media = typeof import('../core/media-normalize.js');
  const old: Media = await originalCore('media-normalize');
  const now: Media = await import(pathToFileURL(resolve(runtimeRoot, 'src/media-normalize.js')).href);
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAkQBADs=', 'base64');
  const converted = now.decodeGifFirstFrameToPng(gif);
  assert.ok(converted);
  assert.deepEqual(converted, old.decodeGifFirstFrameToPng(gif));
  assert.deepEqual(now.shrinkPngInPureNode(converted.buffer), old.shrinkPngInPureNode(converted.buffer));
  for (const b of [gif, converted.buffer, Buffer.alloc(13)]) {
    const nowInfo = now.sniffImage(b),
      oldInfo = old.sniffImage(b);
    assert.deepEqual(nowInfo, oldInfo);
    assert.deepEqual(now.planNormalization(nowInfo, b.length), old.planNormalization(oldInfo, b.length));
    assert.deepEqual(now.planAnimation(nowInfo), old.planAnimation(oldInfo));
    const mime = 'image/' + (oldInfo?.format || 'png');
    assert.deepEqual(
      await now.normalizeImageForModel(b, mime),
      await old.normalizeImageForModel(b, mime),
    );
    assert.deepEqual(await now.compressImageForSticker(b), await old.compressImageForSticker(b));
    assert.deepEqual(
      await now.normalizeImageForModel(b, mime, { sliceIndex: 2 }),
      await old.normalizeImageForModel(b, mime, { sliceIndex: 2 }),
    );
  }
  for (const [w, h] of [
    [3072, 512],
    [320, 16384],
    [1280, 1280],
    [704, 32000],
  ] as const) {
    assert.deepEqual(now.computeLongImageSlicePlan(w, h), old.computeLongImageSlicePlan(w, h));
  }
});

import * as imageGuard from '../core/imagegen-guard.js';

test('image budgets preserve per-member overrides, request rollback and Beijing midnight reset', async () => {
  const old: typeof imageGuard = await originalCore('imagegen-guard');
  const config = {
    whitelistEnabled: true,
    allowGroups: ['qq:group:12345', 'wechat:group:abc'],
    groupMemberDailyLimit: 2,
    perGroupUserLimits: '12345:123=1\n12345:555=0\n12345:*=3',
    sessionCooldownSec: 5,
    ownerExempt: true,
  };
  const initial = Date.parse('2026-05-15T15:59:59Z');
  function exercise(api: typeof imageGuard) {
    let now = initial;
    const guard = api.createImagegenGuard({
      getConfig: () => config,
      getRootCfg: () => ({ ownerQQ: 42 }),
      nowFn: () => now,
    });
    const caller = { sessionKey: 'qq:group:12345', callerUserId: 123 };
    const legacy = guard.check({ ...caller, sessionKey: 'group:12345' });
    const token = guard.reserve(caller).reservation;
    assert.ok(token);
    const limit = guard.check(caller);
    const cooldown = guard.check({ ...caller, callerUserId: 321 });
    const forbidden = guard.check({ ...caller, callerUserId: 555 });
    assert.equal(guard.rollback(token), true);
    assert.equal(guard.rollback(token), false);
    const stats = guard.getStats();
    const next = guard.reserve(caller);
    const owner = guard.check({ ...caller, callerUserId: 42 });
    const excluded = guard.check({ sessionKey: 'private:123' });
    const last = guard.getStats();
    now += 10000;
    const nextDay = guard.check(caller);
    return {
      legacy,
      limit,
      cooldown,
      forbidden,
      stats,
      ok: next.allowed,
      owner,
      excluded,
      last,
      nextDay,
      after: guard.getStats(),
    };
  }
  const result = exercise(imageGuard);
  assert.deepEqual(result, exercise(old));
  assert.equal(result.limit.code, 'group_member_daily_limit');
  assert.equal(result.stats.globalUsedToday, 0);
  assert.equal(result.last.globalUsedToday, 1);
  assert.equal(result.nextDay.allowed, true);
  assert.equal(result.after.globalUsedToday, 0);
});

test('reference gallery reads legacy indexes, edits in place and preserves thumbnail selection and studio settings', async (t) => {
  type Studio = typeof import('../core/ref-image-lib.js');
  const old: Studio = await originalCore('ref-image-lib');
  const now: Studio = await import(pathToFileURL(resolve(runtimeRoot, 'src/ref-image-lib.js')).href);
  const rootDir = mkdtempSync(resolve(tmpdir(), 'hakimi-ref-'));
  t.after(() => rmSync(rootDir, { recursive: true, force: true }));
  const prior = old.createRefImageStore({ rootDir }),
    next = now.createRefImageStore({ rootDir });
  const dataBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const first = prior.add({ name: '猫猫', tags: '猫,哈基米', isSelf: true, dataBase64 });
  prior.updateStudioConfig({
    provider: 'comfyui',
    apiKey: 'test-only',
    imagegenGuard: { sessionHourlyLimit: 3 },
  });
  assert.deepEqual(next.list(), prior.list());
  assert.deepEqual(next.getSelfEntry(), prior.getSelfEntry());
  assert.deepEqual(await next.getSelfThumbCache(), await prior.getSelfThumbCache());
  const outfit = next.add({
    category: 'outfit',
    name: '礼服',
    tags: ['礼', '裙子'],
    priority: 10,
    dataBase64,
  });
  next.update(first.id, { note: '角色设定', priority: 4 });
  next.updateStudioConfig({ apiKey: '', comfyuiSteps: 55 });
  assert.deepEqual(next.list(), prior.list());
  assert.deepEqual(next.getStudioConfig(), prior.getStudioConfig());
  assert.equal(prior.getStudioConfig().apiKey, 'test-only');
  assert.equal(next.getStudioConfig({ maskSecret: true }).apiKey, '');
  assert.deepEqual(prior.readFileBuffer(outfit.id), next.readFileBuffer(outfit.id));
  for (const query of ['裙子', '哈基米穿上礼服', '礼', '送礼物']) {
    const matches = next.matchByText(query);
    assert.deepEqual(matches, prior.matchByText(query));
    assert.equal(now.buildRefImagePromptHint(matches), old.buildRefImagePromptHint(matches));
  }
  next.setSelf(outfit.id);
  assert.equal(prior.getSelfEntry()?.id, outfit.id);
  prior.remove(first.id);
  assert.deepEqual(next.list(), prior.list());
});

test('studio workflow substitution and multipart image fallback match 4.9.10 without a network connection', async (t) => {
  type Studio = typeof import('../core/ref-image-lib.js');
  const old: Studio = await originalCore('ref-image-lib');
  const current: Studio = await import(pathToFileURL(resolve(runtimeRoot, 'src/ref-image-lib.js')).href);
  const outputDir = mkdtempSync(resolve(tmpdir(), 'hakimi-studio-'));
  t.after(() => rmSync(outputDir, { recursive: true, force: true }));
  const workflow = {
    prompt: 'demo',
    seed: 733,
    workflowJson: JSON.stringify({
      1: { class_type: 'CLIPTextEncode', inputs: { text: '{{PROMPT}}' } },
      2: { class_type: 'KSampler', inputs: { seed: 0 } },
      3: { class_type: 'LoadImage', inputs: { image: '{{REF_IMAGE}}' } },
    }),
    refImageName: 'demo.png',
  };
  assert.deepEqual(current.buildComfyUiWorkflow(workflow), old.buildComfyUiWorkflow(workflow));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  async function exercise(api: Studio) {
    const calls: string[] = [];
    const result = await api.generateImageViaOpenAiCompat({
      baseUrl: 'https://example.invalid',
      apiKey: 'mock',
      prompt: 'demo',
      outputDir,
      referenceImages: [{ buffer: png }],
      fetchImpl: async (url, init) => {
        calls.push(url + ' ' + (init.body instanceof FormData ? 'multipart' : 'json'));
        return calls.length === 1
          ? new Response('unsupported', { status: 404 })
          : Response.json({ data: [{ b64_json: png.toString('base64') }] });
      },
    });
    return {
      calls,
      usedEditEndpoint: result.usedEditEndpoint,
      usedReferenceCount: result.usedReferenceCount,
      bytes: readFileSync(result.outputPath),
    };
  }
  assert.deepEqual(await exercise(current), await exercise(old));
});

import * as codexImages from '../core/codex-imagegen.js';

test('Codex image adapter honors explicit executable and preserves reference labeling', async () => {
  const old: typeof codexImages = await originalCore('codex-imagegen');
  const candidate = resolve('package.json');
  assert.equal(codexImages.resolveCodexBinary(candidate), old.resolveCodexBinary(candidate));
  for (const refFiles of [[], [{ filePath: 'ref_A.png', label: '角色\nA', note: '冬装' }]]) {
    const input = { prompt: '  画一只小猫  ', transparent: true, shape: '16:9', refFiles };
    assert.equal(codexImages.buildSafeImageGenEnvelope(input), old.buildSafeImageGenEnvelope(input));
  }
});

test('role card audit, avatar export, deterministic ZIP and offline model fallback preserve 4.9.10 formats', async () => {
  type Cards = typeof import('../core/role-cocreate-and-share.js');
  const old: Cards = await originalCore('role-cocreate-and-share');
  const current: Cards = await import(
    pathToFileURL(resolve(runtimeRoot, 'src/role-cocreate-and-share.js')).href
  );
  const draft = { roleName: '小雪', prompt: '温和的日常聊天助手', hasImage: true };
  assert.deepEqual(current.buildCoCreatePrompts(draft), old.buildCoCreatePrompts(draft));
  assert.deepEqual(current.buildFallbackCoCreatedSpec(draft), old.buildFallbackCoCreatedSpec(draft));
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const avatar = current.decodeOptionalAvatarDataUrl(png);
  assert.ok(avatar);
  const opts = {
    roleName: '小雪',
    rawContent:
      '---\nid: snow\nname: 小雪\nauthor: Example\nlicense: MIT\navatarCredit: Example\n---\n{{char}} 正在和 {{user}} 说话。',
    avatarBuffer: avatar.buffer,
    avatarFileName: 'avatar.png',
  };
  const actual = current.buildSoulCardsSubmissionZip(opts);
  const expected = old.buildSoulCardsSubmissionZip(opts);
  assert.deepEqual(actual, expected);
  assert.deepEqual(
    current.readZipEntriesFromBuffer(expected.zipBuffer),
    old.readZipEntriesFromBuffer(actual.zipBuffer),
  );
  const privacy = {
    ...opts,
    rawContent: opts.rawContent + ' QQ: 123456789',
    ownerQq: '123456789',
    autoRedact: true,
  };
  assert.deepEqual(current.inspectRoleCardForSharing(privacy), old.inspectRoleCardForSharing(privacy));
  const config = { semanticAux: { chatJson: async () => ({ name: 'sample' }) } };
  const prompt = { systemPrompt: 'test', userPrompt: 'test' };
  assert.deepEqual(
    await current.createRoleCoCreateLlmRunner(config)(prompt),
    await old.createRoleCoCreateLlmRunner(config)(prompt),
  );
});

test('hotplug extensions preserve settings, disable state and sandboxed chat decisions across versions', async (t) => {
  type Extensions = typeof import('../core/extensions-loader.js');
  const old: Extensions = await originalCore('extensions-loader');
  const now: Extensions = await import(pathToFileURL(resolve(runtimeRoot, 'src/extensions-loader.js')).href);
  const stateDir = mkdtempSync(resolve(tmpdir(), 'hakimi-ext-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const extensionsDir = resolve(stateDir, 'extensions');
  (await import('node:fs')).mkdirSync(extensionsDir);
  writeFileSync(
    resolve(extensionsDir, 'greeting.mjs'),
    [
      'export default { id: "greeting", name: "Greeting", version:"1.0.0",',
      'settings: [{key:"greet",type:"text",default:"hello"},{key:"privateSetting",type:"password",default:""}],',
      'commands:{"/greet": ({config})=>({handled:true,reply:config.greet})},',
      'hooks:{onBeforeWake:()=>({extraPrompt:"example text",pokeBack:true}),onMessage:({text})=>({block:text==="stop",reply:"ok",recordToHistory:true})},',
      'actions:{preview:({config})=>config.greet}};',
    ].join('\n'),
  );
  const previous = old.createExtensionManager({ extensionsDir, stateDir, sandbox: false });
  const current = now.createExtensionManager({ extensionsDir, stateDir, sandbox: true });
  try {
    await previous.init();
    assert.ok((await previous.updateConfig('greeting', { greet: '问候', privateSetting: 'sample' })).ok);
    await current.init();
    assert.deepEqual(current.getConfig('greeting'), previous.getConfig('greeting'));
    assert.equal(current.getConfig('greeting', { maskSecrets: true }).privateSetting, '');
    assert.deepEqual(await current.runCommand('/greet'), await previous.runCommand('/greet'));
    for (const hook of ['onBeforeWake', 'onMessage'])
      assert.deepEqual(
        await current.runHook(hook, { text: 'stop' }),
        await previous.runHook(hook, { text: 'stop' }),
      );
    const action = await current.runAction('greeting', 'preview');
    assert.equal(action.result, '问候');
    assert.ok((await current.updateConfig('greeting', { greet: '再见' })).ok);
    assert.ok(current.setEnabled('greeting', false).ok);
    await previous.reload();
    assert.deepEqual(previous.getConfig('greeting'), current.getConfig('greeting'));
    assert.equal(previous.list().find((r) => r.id === 'greeting')?.enabled, false);
    assert.deepEqual(await previous.runCommand('/greet'), { handled: false });
  } finally {
    await current.close();
    await previous.close();
  }
});

test('soul market keeps catalogs, receipts, avatar bytes, modification checks and local copies interoperable', async (t) => {
  type Market = typeof import('../core/soul-market.js');
  const old: Market = await originalCore('soul-market');
  const now: Market = await import(pathToFileURL(resolve(runtimeRoot, 'src/soul-market.js')).href);
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-soul-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fs = await import('node:fs');
  const rolesDir = resolve(root, 'roles');
  fs.mkdirSync(rolesDir);
  const index = {
    cards: [
      {
        id: 'snow',
        kind: 'character',
        version: '1.0.0',
        defaultLanguage: 'zh-CN',
        variants: {
          'zh-CN': { path: 'snow/card.md', name: '雪花' },
          en: { path: 'snow/card.en.md', name: 'Snow' },
        },
      },
    ],
  };
  const markdown = '---\nid: snow\nname: 雪花\n---\n你好，{{user}}。';
  const options = {
    stateDir: resolve(root, 'state'),
    rolesDir,
    snapshotsDir: resolve(root, 'snapshots'),
    validateRoleName: (n: string) => n,
    validateRoleContent: (s: string) => s,
    readRoleContent: (name: string) => readFileSync(resolve(rolesDir, name + '.md'), 'utf8'),
    writeRoleContent: (name: string, body: string) =>
      writeFileSync(resolve(rolesDir, name + '.md'), body),
    listRoles: () => fs.readdirSync(rolesDir).map((f) => f.replace(/\.md$/, '')),
    fetchImpl: async (url: string) =>
      url.endsWith('index.json') ? Response.json(index) : new Response(markdown),
  };
  const prior = old.createSoulMarketManager(options);
  const next = now.createSoulMarketManager(options);
  const input = { idOrKey: 'characters/snow', roleName: 'snow' };
  assert.ok((await prior.adoptCard(input)).ok);
  assert.deepEqual(next.loadReceipts(), prior.loadReceipts());
  const entries = await next.listCatalog();
  assert.equal(entries.fromCache, true);
  assert.equal(entries.cards[0]?.adoption.locallyModified, false);
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  next.uploadRoleAvatar({ roleName: 'snow', dataBase64: png, fileName: 'avatar.png' });
  assert.deepEqual(prior.readRoleAvatar('snow'), next.readRoleAvatar('snow'));
  options.writeRoleContent('snow', options.readRoleContent('snow') + '\nlocal customization');
  assert.equal((await next.listCatalog()).cards[0]?.adoption.locallyModified, true);
  const conflict = await next.adoptCard(input);
  assert.equal(conflict.ok, false);
  assert.deepEqual(conflict, await prior.adoptCard(input));
  assert.ok((await next.adoptCard({ ...input, strategy: 'save_copy' })).ok);
  assert.deepEqual(prior.loadReceipts(), next.loadReceipts());
  assert.equal(options.listRoles().length, 2);
});

test('market stats preserve discussion IDs, reactions and versioned download aggregation', async () => {
  type Stats = typeof import('../core/discussions-stats-sync.js');
  const old: Stats = await originalCore('discussions-stats-sync');
  const now: Stats = await import('../core/discussions-stats-sync.js');
  function exercise(api: Stats) {
    const conversations = [
      {
        title: '[mod:old]',
        body: '<!-- mod-id: Demo -->',
        number: 91,
        url: 'https://github.com/test/repo/discussions/91',
        reactionGroups: [
          { content: 'HEART', users: { totalCount: 3 } },
          { content: 'CONFUSED', totalCount: 2 },
        ],
        comments: { totalCount: 4 },
      },
      { title: '[ext:demo-2]', reactions: { THUMBS_UP: 5 } },
    ];
    const downloadsMap = api.parseJsDelivrDownloadCounts({
      files: [
        { name: '/packages/demo-v1.2.3.zip', hits: 4 },
        { name: '/packages/demo-v1.0.0.zip', hits: { total: 3 } },
        { name: '/other/demo-v1.zip', hits: 20 },
      ],
    });
    assert.equal(downloadsMap.get('demo'), 7);
    assert.equal(api.extractDiscussionItemId(conversations[0]), 'demo');
    return api.mergeStatsIntoCatalog({ modules: [{ id: 'demo' }, { id: 'demo-2' }] }, conversations, {
      downloadsMap,
      generatedAt: '2026-05-01T12:00:00Z',
    });
  }
  assert.deepEqual(exercise(now), exercise(old));
});

test('extension marketplace accepts 4.9.10 scripts, ZIP payloads and remote references without network access', async () => {
  type Pub = typeof import('../core/extension-publisher.js');
  type Remote = typeof import('../core/market-remote-import.js');
  const old: Pub = await originalCore('extension-publisher');
  const now: Pub = await import(pathToFileURL(resolve(runtimeRoot, 'src/extension-publisher.js')).href);
  const legacy: Remote = await originalCore('market-remote-import');
  const current: Remote = await import(
    pathToFileURL(resolve(runtimeRoot, 'src/market-remote-import.js')).href
  );
  const link = 'https://github.com/test/demo/blob/main/demo.mjs';
  for (const spec of ['#15', 'https://github.com/test/repo/tree/main/extensions/demo', link])
    assert.deepEqual(current.parseRemoteExtensionSpec(spec), legacy.parseRemoteExtensionSpec(spec));
  const content =
    'export default { id:"demo", name:"Demo", version:"1.0.0", commands:{"/demo":()=>({reply:"ok"})} };';
  const fetcher = async () => new Response(content);
  assert.deepEqual(
    await current.resolveRemoteExtensionInput(link, { fetcher }),
    await legacy.resolveRemoteExtensionInput(link, { fetcher }),
  );
  const script = { files: [{ path: 'demo.mjs', content }] };
  const normalized = old.normalizeLocalExtensionInput(script);
  assert.deepEqual(now.normalizeLocalExtensionInput(script), normalized);
  const zip: typeof import('../core/extension-zip.js') = await originalCore('extension-zip');
  const zipped = { zipBase64: zip.createZipBuffer([...normalized.files]).toString('base64') };
  assert.deepEqual(now.normalizeLocalExtensionInput(zipped), old.normalizeLocalExtensionInput(zipped));
  assert.deepEqual(
    now.auditExtensionFileEntries('demo', normalized.files),
    old.auditExtensionFileEntries('demo', normalized.files),
  );
});

test('market local approvals, rejected replacements and restored extension contents survive migration', async (t) => {
  type Market = typeof import('../core/extension-market.js');
  type Extensions = typeof import('../core/extensions-loader.js');
  const old: Market = await originalCore('extension-market');
  const now: Market = await import(pathToFileURL(resolve(runtimeRoot, 'src/extension-market.js')).href);
  const ext: Extensions = await import(pathToFileURL(resolve(runtimeRoot, 'src/extensions-loader.js')).href);
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-market-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const manager = ext.createExtensionManager({ stateDir: root, sandbox: false });
  const manifest = { id: 'demo', name: 'Demo', version: '1.0.0', capabilities: ['network'] };
  const script =
    'export default { id:"demo", name:"Demo", version:"1.0.0", commands:{"/demo":()=>({reply:"ok"})} };';
  const input = {
    files: [
      { path: 'extension.json', content: JSON.stringify(manifest) },
      { path: 'index.mjs', content: script },
    ],
  };
  const options = {
    extensionManager: manager,
    localCatalogDir: root,
    getConfig: () => ({ extensions: { market: { sourceMode: 'local' } } }),
  };
  writeFileSync(
    resolve(root, 'index.json'),
    JSON.stringify({
      schema: 1,
      modules: [manifest, { id: 'delayed', requires: ['missing'], version: '1.0.0' }],
    }),
  );
  try {
    await manager.init();
    const previous = old.createExtensionMarket(options);
    const current = now.createExtensionMarket(options);
    assert.deepEqual(await current.list(), await previous.list());
    const staged = await current.installLocal(input);
    assert.ok('approvalId' in staged && staged.approvalId);
    const approved = await current.installLocal(
      {},
      { approvalId: staged.approvalId, confirmCapabilities: true },
    );
    assert.ok(approved.ok, JSON.stringify(approved));
    const path = resolve(manager.extensionsDir, 'demo', 'index.mjs');
    assert.equal(readFileSync(path, 'utf8'), script);
    const failed = await current.installLocal(
      { overrideId: 'demo', files: [{ path: 'index.mjs', content: 'export default ???' }] },
      { overwrite: true },
    );
    assert.equal(failed.ok, false);
    assert.ok(
      'error' in failed && failed.error && /已自动回滚原版本/.test(failed.error),
      JSON.stringify(failed),
    );
    assert.equal(readFileSync(path, 'utf8'), script);
    assert.deepEqual(await current.list(), await previous.list());
    assert.equal((await previous.remove('demo', { allowLocal: true })).ok, true);
  } finally {
    await manager.close();
  }
});

test('wallpaper JPEG, PNG and composited scenes match 4.9.10 pixels and layer visibility', async () => {
  type Engine = typeof import('../core/wallpaper-engine.js');
  const old: Engine = await originalCore('wallpaper-engine');
  const now: Engine = await import('../core/wallpaper-engine.js');
  const jpeg = readFileSync(resolve('compat/assets/author-avatar.jpg'));
  assert.deepEqual(now.decodeJpegToRgba(jpeg), old.decodeJpegToRgba(jpeg));
  const rgba = Buffer.from([250, 20, 30, 255, 0, 1, 2, 127, 0, 0, 0, 0, 255, 250, 240, 255]);
  const png = old.encodeRgbaToPng(rgba, 2, 2);
  assert.deepEqual(now.encodeRgbaToPng(rgba, 2, 2), png);
  assert.deepEqual(now.decodePngToRgba(png)?.rgba, rgba);
  const files = new Map<string, Buffer>([
    [
      'scene.json',
      Buffer.from(
        JSON.stringify({
          general: { orthogonalprojection: { width: 4, height: 4 } },
          objects: [
            { image: 'solidlayer', color: '0.5 0.1 0.2' },
            { id: 1, image: 'tile.json', size: '4 4' },
            {
              parent: 1,
              image: 'tile.json',
              origin: '1 2',
              angles: '0 0 0.7',
              visible: { user: 'overlay' },
            },
          ],
        }),
      ),
    ],
    ['tile.json', Buffer.from('{"material":"tile-material.json"}')],
    ['tile-material.json', Buffer.from('{"passes":[{"textures":["tiles"]}]}')],
    ['materials/tiles.tex', png],
  ]);
  const entries = Array.from(files, ([path, bytes]) => ({ path, slice: () => bytes }));
  function draw(engine: Engine, overlay: boolean) {
    return engine.compositeScenePkgEntries(entries, {
      wireProps: { overlay },
      encodeRgbaToPng: engine.encodeRgbaToPng,
      decodeTexBuffer: (buffer) => ({
        kind: 'encoded',
        ext: '.png',
        mime: 'image/png',
        buffer,
        width: 2,
        height: 2,
        opaqueRatio: 0.75,
      }),
    });
  }
  for (const overlay of [false, true]) {
    const result = draw(now, overlay);
    assert.ok(result?.kind === 'composited');
    assert.equal(result.layerCount, overlay ? 3 : 2);
    assert.deepEqual(result, draw(old, overlay));
  }
  assert.deepEqual(now.lz4DecompressBlock(Buffer.from([0x40, 8, 7, 6, 5]), 4), Buffer.from([8, 7, 6, 5]));
});

test('wallpaper routes retain old UI preferences, Steam paths and custom gallery files', async (t) => {
  type Engine = typeof import('../core/wallpaper-engine.js');
  const old: Engine = await originalCore('wallpaper-engine');
  const now: Engine = await import('../core/wallpaper-engine.js');
  const { createWallpaperRoutes } = await import('../core/routes/wallpaper-routes.js');
  const { mkdirSync } = await import('node:fs');
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-wallpaper-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const state = resolve(root, 'state'),
    gallery = resolve(root, 'gallery'),
    prism = resolve(root, 'prism');
  for (const folder of [state, gallery, prism]) mkdirSync(folder);
  writeFileSync(resolve(prism, 'config.json'), '{}');
  const prefsPath = resolve(state, 'ui-prefs.json');
  const initial = {
    theme: 'dark',
    custom: { scale: 1.3 },
    wallpaper: { mode: 'none', muted: true, volume: 0.3, customFolders: [gallery] },
  };
  writeFileSync(prefsPath, JSON.stringify(initial));
  writeFileSync(
    resolve(gallery, 'wallpaper.png'),
    old.encodeRgbaToPng(Buffer.from([44, 11, 0, 255]), 1, 1),
  );
  assert.deepEqual(now.scanCustomFolderItems(gallery), old.scanCustomFolderItems(gallery));
  const vdf = '"path" ' + JSON.stringify(gallery);
  assert.deepEqual(now.parseLibraryFoldersVdf(vdf), old.parseLibraryFoldersVdf(vdf));
  const handler = createWallpaperRoutes({
    STATE_DIR: state,
    homeDir: root,
    explicitSteamRoots: [],
    explicitPrismDataDir: prism,
    readJsonSafe: (path) => JSON.parse(readFileSync(path, 'utf8')),
    atomicWriteJson: (path, payload) => writeFileSync(path, JSON.stringify(payload)),
  });
  const { Socket } = await import('node:net');
  const { IncomingMessage, ServerResponse } = await import('node:http');
  const socket = new Socket();
  t.after(() => {
    socket.destroy();
  });
  const req = new IncomingMessage(socket);
  req.method = 'POST';
  const res = new ServerResponse(req);
  const sent: Record<string, unknown>[] = [];
  const edit = { volume: 2.8, playbackRate: 0.22, interactiveWeb: true, customFolders: [] };
  assert.ok(
    await handler(req, res, new URL('http://localhost/api/ui-prefs/wallpaper/apply'), {
      readBody: async () => edit,
      sendJson: (payload) => {
        sent.push(payload);
      },
    }),
  );
  assert.equal(sent[0]?.ok, true);
  const stored = JSON.parse(readFileSync(prefsPath, 'utf8'));
  assert.equal(stored.theme, initial.theme);
  assert.deepEqual(stored.custom, initial.custom);
  assert.deepEqual(
    stored.wallpaper,
    old.normalizeWallpaperPrefs({ ...initial.wallpaper, ...edit, customFolders: [gallery] }),
  );
});

test('local video clips, message references and watch notes remain readable in either direction', async (t) => {
  type Native = typeof import('../core/native-media.js');
  const old: Native = await originalCore('native-media');
  const now: Native = await import(pathToFileURL(resolve(runtimeRoot, 'src/native-media.js')).href);
  const buffer = Buffer.from('000000106674797069736f6d00000001', 'hex');
  assert.equal(now.detectVideoFormat(buffer), '.mp4');
  for (const durationSec of [0, 1, 300, 600, 1800])
    assert.deepEqual(
      now.computeDynamicVideoRateCap({ durationSec }),
      old.computeDynamicVideoRateCap({ durationSec }),
    );
  for (const [source, target] of [
    [old, now],
    [now, old],
  ] as const) {
    const stateDir = mkdtempSync(resolve(tmpdir(), 'hakimi-media-'));
    t.after(() => rmSync(stateDir, { recursive: true, force: true }));
    const nowMs = Date.now();
    const args = {
      stateDir,
      sessionKey: 'qq:group:1024',
      messageId: '567',
      nowMs,
      fileTtlMs: 5000,
      noteTtlMs: 15000,
    };
    const added = await source.prepareLocalVideoWithCache({
      ...args,
      buffer,
      durationSec: 5,
      ffmpegPath: resolve(stateDir, 'unused'),
    });
    assert.ok(added.ok, JSON.stringify(added));
    assert.deepEqual(target.loadAndPruneLocalVideoCache(args), source.loadAndPruneLocalVideoCache(args));
    target.saveLocalVideoWatchNote({ ...args, note: 'first\r\nsecond' });
    const hit = source.lookupLocalVideoCacheByMessage(args)?.[0];
    assert.ok(hit?.fileCached);
    assert.equal(hit.watchNote, 'first\nsecond');
    const afterFileExpiry = target.lookupLocalVideoCacheByMessage({ ...args, nowMs: nowMs + 5001 })?.[0];
    assert.equal(afterFileExpiry?.fileCached, false);
    assert.equal(afterFileExpiry?.watchNote, hit.watchNote);
    assert.equal(source.lookupLocalVideoCacheByMessage({ ...args, nowMs: nowMs + 15001 }), null);
    assert.deepEqual(target.loadAndPruneLocalVideoCache({ ...args, nowMs: nowMs + 15002 }), {
      entries: {},
      messageIndex: {},
    });
  }
});

test('TTS settings, role matching, markup, cancellation and cached file reuse match 4.9.10', async (t) => {
  type Engine = typeof import('../core/v5/tts-core.js');
  const old: Engine = await originalCore('tts-engine');
  const now: Engine = await import(pathToFileURL(resolve(runtimeRoot, 'src/v5/tts-core.js')).href);
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-voice-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cfg = {
    engine: 'openai',
    voice: 'Mary',
    strictRoleVoice: true,
    rate: '+123%',
    maxTextChars: 100,
    openaiBaseUrl: 'https://example.invalid/v1/',
    roleVoices: {
      Demo: { engine: 'openai', openaiVoice: 'Local' },
      Other: { engine: 'googlecloud', googlecloudVoice: 'en-US-Wavenet-A' },
    },
  };
  assert.deepEqual(now.normalizeTtsConfig(cfg), old.normalizeTtsConfig(cfg));
  assert.deepEqual(now.maskTtsConfig(cfg), old.maskTtsConfig(cfg));
  for (const role of ['demo', 'Demo', 'Other', 'missing'])
    assert.deepEqual(now.resolveRoleTtsConfig(cfg, role), old.resolveRoleTtsConfig(cfg, role));
  const sample = '（点头）<whisper>明天再见</whisper> [smile] **好**';
  for (const preserve of [true, false])
    assert.equal(now.cleanTextForTts(sample, 15, preserve), old.cleanTextForTts(sample, 15, preserve));
  assert.equal(now.stripTtsPerformanceMarkup(sample), old.stripTtsPerformanceMarkup(sample));
  const response = Buffer.alloc(1024);
  response.write('RIFF');
  response.write('WAVE', 8);
  async function exercise(api: Engine) {
    let count = 0;
    const options = {
      config: { ...cfg, openaiApiKey: 'fixture' },
      roleName: 'demo',
      cacheDir: root,
      text: '晚安啦',
      fetchImpl: async () => {
        count++;
        return new Response(response, { headers: { 'content-type': 'audio/wav' } });
      },
    };
    const first = await api.synthesizeSpeech(options);
    const hit = await api.synthesizeSpeech(options);
    assert.equal(count, 1);
    assert.notEqual(first.filePath, hit.filePath);
    assert.deepEqual(readFileSync(hit.filePath), response);
    const stop = new AbortController();
    stop.abort();
    await assert.rejects(() => api.synthesizeSpeech({ ...options, signal: stop.signal }));
    return {
      engine: first.engineUsed,
      displayText: first.displayText,
      bytes: hit.bytes,
      mimeType: hit.mimeType,
      cached: 'cached' in hit && hit.cached,
    };
  }
  assert.deepEqual(await exercise(now), await exercise(old));
});

test('Qzone feeds and cross-midnight ledgers survive a 4.9.10 to 5.0 round trip', async (t) => {
  type Qzone = typeof import('../core/qzone-client.js');
  const old: Qzone = await originalCore('qzone-client');
  const now: Qzone = await import(pathToFileURL(resolve(runtimeRoot, 'src/qzone-client.js')).href);
  const stateDir = mkdtempSync(resolve(tmpdir(), 'hakimi-zone-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const stamp = Date.parse('2026-05-01T15:59:59Z');
  const topic = { tid: 'feed1234', hostUin: '534567', contentPreview: '春雨', myComment: '你好' };
  const feed = JSON.stringify({
    data: {
      feeds: [
        { ...topic, uin: topic.hostUin, nick: 'Tom &amp; Xu', content: '你好' },
        { tid: topic.tid, uin: topic.hostUin, content: 'duplicate' },
      ],
    },
  });
  assert.deepEqual(now.parseQzoneFriendFeedsPayload(feed), old.parseQzoneFriendFeedsPayload(feed));
  const previous = old.createQzoneClient({ stateDir });
  previous.markFeedSeen(topic.tid, topic.hostUin, stamp);
  previous.trackFeedForReplies(topic, stamp);
  const current = now.createQzoneClient({ stateDir });
  assert.deepEqual(current.getLedgerSummary(stamp), previous.getLedgerSummary(stamp));
  current.markCommentReplied('cid', topic.tid, topic.hostUin, true, stamp + 2000);
  const reopened = old.createQzoneClient({ stateDir });
  assert.equal(reopened.hasRepliedComment('cid', stamp + 2000), true);
  assert.equal(reopened.hasSeenFeed(topic.tid, topic.hostUin, stamp + 2000), true);
  assert.deepEqual(reopened.getTrackedFeeds(stamp + 2000), current.getTrackedFeeds(stamp + 2000));
  assert.equal(reopened.getLedgerSummary(stamp + 2000).dateStr, '2026-05-02');
  const testClient = now.createQzoneClient({
    stateDir,
    getConfig: () => ({
      enabled: true,
      cookieMode: 'manual',
      manualCookie: 'uin=o123456; skey=fixture-only',
    }),
    fetchImpl: async () =>
      new Response(
        'callback(' +
          JSON.stringify({
            commentlist: [
              {
                tid: 'cid',
                uin: 123456,
                content: '<b>hello</b>',
                list_3: [{ id: 'reply', uin: 876543, content: 'ok' }],
              },
            ],
          }) +
          ')',
      ),
  });
  const comments = await testClient.listFeedComments({ tid: topic.tid }, stamp);
  assert.equal(comments.ok, true);
  assert.equal(comments.comments[0]?.content, 'hello');
  assert.equal(comments.comments.length, 2);
});

test('music metadata, link routing and persisted listening cards survive an offline upgrade', async (t) => {
  type Music = typeof import('../core/music-client.js');
  type Together = typeof import('../core/ncm-together.js');
  const old: Music = await originalCore('music-client');
  const now: Music = await import(pathToFileURL(resolve(runtimeRoot, 'src/music-client.js')).href);
  const before: Together = await originalCore('ncm-together');
  const after: Together = await import(pathToFileURL(resolve(runtimeRoot, 'src/ncm-together.js')).href);
  for (const query of [
    'netease:12345',
    'qq:abc123',
    'https://y.qq.com/n/ryqq/songDetail/abcde',
    'https://music.163.com/song?id=12345',
    'https://st.music.163.com/listen-together/share/?roomId=test',
    'sample',
  ]) {
    assert.deepEqual(now.extractMusicTargetFromInput(query), old.extractMusicTargetFromInput(query));
    assert.deepEqual(after.extractNcmLinkInfo(query), before.extractNcmLinkInfo(query));
  }
  const candidates = [
    { title: 'Test', artists: 'Sample', id: '30001' },
    { title: 'Other', artists: 'Blog', id: '30002' },
  ];
  assert.deepEqual(
    after.filterAndRankMusicCandidates(candidates, 'Sample'),
    before.filterAndRankMusicCandidates(candidates, 'Sample'),
  );
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-metadata-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const settings = {
    stateFile: resolve(root, 'ncm-together.json'),
    cacheDir: root,
    getConfig: () => ({ enabled: false, processHookEnabled: false }),
  };
  const prev = before.createNcmTogetherManager(settings);
  const saved = prev.saveSongCard('30001', {
    name: 'Sample',
    artist: 'Test',
    durationSec: 42,
    mood: '平静',
  });
  const current = after.createNcmTogetherManager(settings);
  assert.deepEqual(current.getSongCard('30001'), saved.card);
  const amended = current.saveSongCard('30001', { summary: '已保存' });
  const legacy = before.createNcmTogetherManager(settings);
  assert.deepEqual(legacy.getSongCard('30001'), amended.card);
  assert.equal((await current.getStatusSnapshot()).songCardsCount, 1);
});

test('Bilibili preserves exact IDs, member bindings and round-trip video notes without network access', async (t) => {
  type Bili = typeof import('../core/bili-client.js');
  const old: Bili = await originalCore('bili-client');
  const now: Bili = await import(pathToFileURL(resolve(runtimeRoot, 'src/bili-client.js')).href);
  const raw =
    '{"mid":9223372036854775807,"ts":9007199254740991,"label":"1234567890123456789","values":[-9007199254740992,1.42e9]}';
  assert.deepEqual(now.parseExactJson(raw), old.parseExactJson(raw));
  assert.equal(now.parseExactJson(raw).mid, '9223372036854775807');
  const config = {
    enabled: true,
    ownerMid: '55555',
    memberBindings: [
      { mid: '55555', groupId: '987654', userId: '111111' },
      { mid: '22222', groupId: 'qq:group:987654', userId: '111111', nickname: 'Alex' },
      { mid: '33333', groupId: 'wechat:group:987654', userId: 'name:Test' },
    ],
  };
  const cfg = now.normalizeBiliConfig(config);
  assert.deepEqual(cfg, old.normalizeBiliConfig(config));
  assert.equal(now.findBiliMemberBindingByMid(cfg, '55555'), null);
  assert.equal(
    now.findBiliMemberBindingByGroupUser(cfg, {
      platform: 'wechat',
      groupId: '987654',
      userId: 'name:Test',
    })?.mid,
    '33333',
  );
  for (const url of [
    'av1234',
    'https://www.bilibili.com/video/BV1xx411c7mD?p=2',
    'https%3A%2F%2Fwww.bilibili.com%2Fvideo%2Fav1234%3Fp%3D2',
    'not-a-video',
  ]) {
    assert.deepEqual(now.parseVideoIdentifier(url), old.parseVideoIdentifier(url));
  }
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-bili-parity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let stamp = 1800000000000;
  const options = {
    dataDir: root,
    now: () => stamp,
    fetchImpl: async () => {
      throw new Error('offline sample');
    },
  };
  const legacy = old.createBiliClient(options);
  const first = await legacy.saveVideoWatchNote('BV1xx411c7mD?p=2', {
    note: 'a\r\nb',
    sessionKey: 'qq:group:12345',
    noteCacheTtlMs: 120000,
  });
  const next = now.createBiliClient(options);
  assert.equal(next.getVideoCache().entries[first.key]?.watchNote, 'a\nb');
  stamp += 1000;
  const edit = await next.saveVideoWatchNote('BV1xx411c7mD', {
    page: 2,
    note: 'changed',
    sessionKey: 'qq:group:67890',
    noteCacheTtlMs: 120000,
  });
  assert.equal(edit.key, first.key);
  const restored = old.createBiliClient(options).getVideoCache().entries[first.key];
  assert.equal(restored?.watchNote, 'changed');
  assert.deepEqual(restored?.watchedBySessions, {
    'qq:group:12345': stamp - 1000,
    'qq:group:67890': stamp,
  });
  stamp += 120001;
  assert.deepEqual(next.getVideoCache().entries, {});
});

test('Whale preserves contact IDs, forward replies and launcher configuration across upgrade and rollback', async (t) => {
  type Whale = typeof import('../core/whale/id-store-and-config.js');
  type Launcher = typeof import('../core/whale-bridge-launcher.js');
  const old: Whale = await originalCore('whale/id-store-and-config');
  const now: Whale = await import(
    pathToFileURL(resolve(runtimeRoot, 'src/whale/id-store-and-config.js')).href
  );
  const prev: Launcher = await originalCore('whale-bridge-launcher');
  const next: Launcher = await import(
    pathToFileURL(resolve(runtimeRoot, 'src/whale-bridge-launcher.js')).href
  );
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-whale-parity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = resolve(root, 'wechat-id-map.json');
  const legacy = new old.WhaleWeChatIdStore(file);
  const friend = legacy.upsert({
    wxKey: 'wxid_sample_user',
    displayName: 'Test',
    remark: 'Alias',
    wechatId: 'sample',
  }).record;
  const group = legacy.upsert({ wxKey: 'sample@chatroom', isGroup: true, displayName: 'Example' }).record;
  const migrated = new now.WhaleWeChatIdStore(file);
  assert.deepEqual(migrated.getBySessionKey(friend.sessionKey), friend);
  assert.deepEqual(migrated.findByWxid(group.wxid), group);
  assert.deepEqual(migrated.listFriends(), legacy.listFriends());
  const updated = migrated.upsert({ wxKey: friend.wxid, displayName: 'Renamed' });
  assert.equal(updated.created, false);
  assert.equal(updated.record.id, friend.id);
  const rollback = new old.WhaleWeChatIdStore(file);
  assert.deepEqual(rollback.getByNumericId(friend.id), updated.record);
  assert.deepEqual(rollback.listGroups(), migrated.listGroups());
  assert.deepEqual(rollback.counts(), migrated.counts());
  const cfg = {
    freeChatChance: 2,
    dedicatedPort: 8081,
    managedLauncher: {
      installPath: root,
      enableVoice: false,
      enableSticker: false,
      zeroFocusSend: false,
    },
  };
  assert.deepEqual(now.normalizeWhaleWebhookConfig(cfg), old.normalizeWhaleWebhookConfig(cfg));
  assert.deepEqual(
    next.normalizeWhaleManagedLauncherConfig(cfg.managedLauncher),
    prev.normalizeWhaleManagedLauncherConfig(cfg.managedLauncher),
  );
  assert.equal(next.buildHakimiBridgeBootstrapPy(), prev.buildHakimiBridgeBootstrapPy());
  for (const sample of [
    '[SILENT]',
    '<cat-reply reply="42" at="test">Hello||World</cat-reply>',
    '[拍一拍] [表情:cat]',
  ])
    assert.deepEqual(now.parseWhaleModelReply(sample), old.parseWhaleModelReply(sample));
});
test('help catalog preserves plugin collision, owner-only filtering and channel-specific menus', async () => {
  type Hub = typeof import('../core/command-hub.js');
  const old: Hub = await originalCore('command-hub');
  const now: Hub = await import(pathToFileURL(resolve(runtimeRoot, 'src/command-hub.js')).href);
  const plugins = ['one', 'two'].map((id) => ({
    id,
    enabled: true,
    name: id,
    menuCommands: [
      { cmd: 'ping', scope: 'all', desc: 'ping' },
      { cmd: 'admin', scope: 'all', ownerOnly: true },
    ],
  }));
  const extensionManager = { list: () => plugins, getMenuCatalog: () => plugins };
  for (const platform of ['qq', 'wechat'])
    for (const isOwner of [true, false]) {
      const opts = {
        platform,
        isOwner,
        extensionManager,
        cfg: { socialV2: { trpg: { enabled: true }, factCheck: { enabled: true } } },
      };
      assert.deepEqual(now.buildGlobalCommandCatalog(opts), old.buildGlobalCommandCatalog(opts));
      for (const q of ['/help', '/命令', '/help admin', '/one ping'])
        assert.deepEqual(now.handleGlobalHelpCommand(q, opts), old.handleGlobalHelpCommand(q, opts));
    }
  assert.equal(now.resolveOnMessagePluginSlash('/ping', extensionManager)?.mode, 'ambiguous');
  assert.equal(now.resolveOnMessagePluginSlash('/two ping', extensionManager)?.extensionId, 'two');
});

type ConsoleData = Record<string, unknown>;
type ConsoleHandler = (
  req: { method: string; headers: ConsoleData },
  res: object,
  url: URL,
  tools: { readBody(): Promise<ConsoleData>; sendJson(v: ConsoleData, status?: number): void },
) => Promise<boolean>;
type ConsoleFactory = (ctx: ConsoleData) => ConsoleHandler;
async function invokeConsoleRoute(handler: ConsoleHandler, path: string, body: ConsoleData) {
  const result: { status: number; body: ConsoleData }[] = [];
  assert.equal(
    await handler({ method: 'POST', headers: {} }, {}, new URL(path, 'http://localhost'), {
      readBody: async () => body,
      sendJson: (v, status = 200) => result.push({ status, body: structuredClone(v) }),
    }),
    true,
  );
  assert.equal(result.length, 1);
  return result[0]!;
}
test('session model overrides round-trip bare keys and keep independent WeChat targets', async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-v5-sessions-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const simulate = async (factory: ConsoleFactory) => {
    const cfg = {
      agy: {
        model: 'global',
        sessionModelOverrides: {
          'group:123': { model: 'old', effort: 'high' },
          'wechat:group:123': { model: 'wx', effort: 'low' },
        },
      },
      other: { unchanged: 12 },
    };
    let saved = structuredClone(cfg);
    const select: ConsoleData[] = [];
    const handler = factory({
      ROOT: root,
      cfg,
      isAgyBackend: true,
      state: { sessions: { 'qq:group:123': 'qq-session' } },
      api: { sessions: { selectModel: async (o: ConsoleData) => select.push(o) } },
      readConfigObject: () => structuredClone(saved),
      atomicWriteJson: (_p: string, o: typeof cfg) => {
        saved = structuredClone(o);
      },
      log: () => {},
      agyEffortOptions: () => ['low', 'high'],
      normalizeReasoningEffort: (v: string) => v,
    });
    const key = 'qq:group:123';
    const set = await invokeConsoleRoute(handler, '/api/engine/session-model', {
      key,
      model: 'selected',
      effort: 'high',
    });
    const after = structuredClone(saved);
    const reset = await invokeConsoleRoute(handler, '/api/engine/session-model', { key, inherit: true });
    assert.equal(set.status, 200);
    assert.equal(reset.status, 200);
    assert.equal(saved.agy.sessionModelOverrides['wechat:group:123'].model, 'wx');
    assert.deepEqual(saved.other, { unchanged: 12 });
    assert.deepEqual(Object.keys(saved.agy.sessionModelOverrides), ['wechat:group:123']);
    return { set, after, reset, saved, select };
  };
  const old = await originalCore('routes/sessions-and-live');
  const now = await import(pathToFileURL(resolve(runtimeRoot, 'src/routes/sessions-and-live.js')).href);
  assert.deepEqual(
    await simulate(now.createSessionsAndLiveRoutes),
    await simulate(old.createSessionsAndLiveRoutes),
  );
});
test('client turn driver preserves version cutoffs, partial replies and cancellation before dispatch', async () => {
  type Runner = typeof import('../core/client-ls-runner.js');
  const old: Runner = await originalCore('client-ls-runner');
  const now: Runner = await import(pathToFileURL(resolve(runtimeRoot, 'src/client-ls-runner.js')).href);
  for (const lsVersion of ['1.90', '2.40.9', '2.41', '3.0', 'custom', ''])
    assert.equal(
      now.shouldDeferArchiveUntilIdle({ lsVersion }),
      old.shouldDeferArchiveUntilIdle({ lsVersion }),
    );
  for (const text of [
    '',
    '<cat-reply seq="5">hello',
    '<cat-reply seq="1">hi</cat-reply>',
    '<cat-reply seq="0">abc|',
    '<cat-reply seq="5">x</cat-re',
  ])
    assert.equal(now.hasPendingGuidedBubble(text), old.hasPendingGuidedBubble(text));
  const opts = {
    conversationId: 'test-cancelled',
    turnState: { aborted: true },
    model: 'test-model',
    fetchImpl: async () => {
      throw new Error('unexpected transport');
    },
  };
  assert.deepEqual(await now.executeClientLsTurn(opts), await old.executeClientLsTurn(opts));
});

test('concurrent role editor rejects outdated revisions and creates a pre-overwrite snapshot', async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-v5-role-edit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const simulate = async (factory: ConsoleFactory, variant: string) => {
    const file = resolve(root, variant + '.md');
    const snapshots = resolve(root, variant + '-snapshots');
    writeFileSync(file, 'old version');
    const handler = factory({
      ROOT: root,
      STATE_DIR: root,
      ROLE_SNAPSHOTS_DIR: snapshots,
      roleFilePath: () => file,
      readRoleContent: () => readFileSync(file, 'utf8'),
      writeRoleContent: (_n: string, v: string) => writeFileSync(file, v),
      validateRoleName: String,
      validateRoleContent: String,
      roleWarnings: () => [],
      log: () => {},
    });
    const body = { name: 'role', content: 'new version', expectedSha256: 'outdated' };
    const conflict = await invokeConsoleRoute(handler, '/api/roles/update', body);
    assert.equal(conflict.status, 409);
    assert.equal(readFileSync(file, 'utf8'), 'old version');
    const saved = await invokeConsoleRoute(handler, '/api/roles/update', {
      ...body,
      forceOverwrite: true,
    });
    assert.equal(saved.status, 200);
    assert.equal(readFileSync(file, 'utf8'), 'new version');
    const card: typeof import('../core/role-card.js') = await originalCore('role-card');
    const list = card.listRoleSnapshots(snapshots, 'role');
    assert.equal(list.length, 1);
    return { conflict, saved };
  };
  const old = await originalCore('routes/console-admin-transports-and-roles');
  const now = await import(
    pathToFileURL(resolve(runtimeRoot, 'src/routes/console-admin-transports-and-roles.js')).href
  );
  assert.deepEqual(
    await simulate(now.createConsoleAdminTransportsAndRolesRoutes, 'now'),
    await simulate(old.createConsoleAdminTransportsAndRolesRoutes, 'old'),
  );
});

test('live stream delivers named sessions and evicts old tabs with exactly one unsubscribe', async () => {
  const { EventEmitter } = await import('node:events');
  const simulate = async (factory: ConsoleFactory) => {
    const listeners = new Set<(event: ConsoleData) => void>();
    let disposed = 0;
    const key = 'qq:private:123';
    const contacts = { friendMap: new Map(), groupMap: new Map() };
    const handler = factory({
      cfg: {},
      state: { sessions: {} },
      isAgyBackend: true,
      memContactsCache: contacts,
      seedContactsCacheFromDisk() {},
      getMemContactsCached: async () => contacts,
      api: {
        getLiveStatus: () => ({ sessions: [{ key }] }),
        getLiveHistory: () => [],
        subscribeLive: (fn: (event: ConsoleData) => void) => {
          listeners.add(fn);
          return () => {
            disposed++;
            listeners.delete(fn);
          };
        },
      },
      buildLiveSessionDisplayPayload: (status: ConsoleData) => ({
        status,
        sessionNames: { [key]: 'friend' },
      }),
    });
    const requests = Array.from({ length: 3 }, () =>
      Object.assign(new EventEmitter(), { method: 'GET', headers: {} }),
    );
    const output: string[][] = [];
    try {
      for (const req of requests) {
        const log: string[] = [];
        output.push(log);
        const res = Object.assign(new EventEmitter(), {
          writeHead(status: number, h: ConsoleData) {
            log.push(String(status), String(h['Content-Type']));
          },
          write(s: string) {
            log.push(s);
          },
          end() {
            log.push('closed');
          },
        });
        assert.equal(
          await handler(req, res, new URL('http://localhost/api/live/stream?v=2&key=' + key), {
            readBody: async () => ({}),
            sendJson: () => assert.fail('unexpected JSON response'),
          }),
          true,
        );
      }
      assert.equal(disposed, 1);
      assert.equal(listeners.size, 2);
      for (const emit of listeners) {
        emit({ key: 'qq:private:456', text: 'skip' });
        emit({ key, text: 'show' });
      }
    } finally {
      for (const req of requests) {
        req.emit('close');
        req.emit('aborted');
      }
    }
    assert.equal(disposed, 3);
    assert.equal(listeners.size, 0);
    assert.equal(output[0]!.at(-1), 'closed');
    assert.match(output[1]![2]!, /friend/);
    assert.match(output[1]!.at(-1)!, /show/);
    assert.equal(output[1]!.join('').includes('skip'), false);
    return output;
  };
  const old = await originalCore('routes/sessions-and-live');
  const now = await import(pathToFileURL(resolve(runtimeRoot, 'src/routes/sessions-and-live.js')).href);
  assert.deepEqual(
    await simulate(now.createSessionsAndLiveRoutes),
    await simulate(old.createSessionsAndLiveRoutes),
  );
});

test('group archives exclude private facts even when stored with a group scope', () => {
  const db = new DatabaseSync(':memory:');
  try {
    schema.initSqliteMemorySchema(db);
    const methods = wiki.createWikiDlqAndRelationMethods({
      db: sqliteAdapter(db),
      expandQqCompatibleScopes: () => ['group:17', 'qq:group:17'],
      formatProfileScope,
      isPrivateProfileGroupId,
      safeParseJsonArray,
      addFact() {
        throw Error('unexpected write');
      },
      archiveFact: () => false,
      consolidateMemberAsync: async () => ({ ok: false }),
    });
    const insert = db.prepare(
      'INSERT INTO memory_facts(scope,content,importance,visibility,no_inject,archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
    );
    for (const archived of [0, 1]) {
      for (const visibility of ['public', 'dm']) {
        insert.run('qq:group:17', visibility + ' sample ' + archived, 3, visibility, 0, archived, 1, 1);
      }
    }
    const detail = methods.getGroupDetail('group:17');
    assert.ok(detail.ok);
    assert.deepEqual(
      detail.facts?.map((f) => f.content),
      ['public sample 0'],
    );
    assert.deepEqual(
      detail.archivedFacts?.map((f) => f.content),
      ['public sample 1'],
    );
  } finally {
    db.close();
  }
});
