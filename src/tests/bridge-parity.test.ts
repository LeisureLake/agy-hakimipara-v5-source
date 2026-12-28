const runtimeRoot = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const bridge = (root: string, name: string) =>
  import(pathToFileURL(resolve(root, 'src/bridge', name + '.js')).href);

test('4.9.10 and 5.0 can read each other’s role cards and agree on warnings', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'role-round-trip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const create = async (root: string) => {
    const mod: typeof import('../core/bridge/role-preset-files.js') = await bridge(
      root,
      'role-preset-files',
    );
    return mod.createRoleAndPresetFileManager({
      rootDir: dir,
      stateDir: dir,
      codeRoot: dir,
      atomicWriteText: (file, s) => writeFileSync(file, s),
      sanitizeRoleName: (name) => String(name).trim(),
    });
  };
  const old = await create('compat'),
    next = await create(runtimeRoot);
  assert.equal(next.validateRoleName('小猫'), old.validateRoleName('小猫'));
  for (const name of ['CON', 'README', '', 'a'.repeat(41)]) {
    assert.throws(
      () => old.validateRoleName(name),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.throws(() => next.validateRoleName(name), { message: err.message });
        return true;
      },
    );
  }
  old.writeRoleContent('小猫', '---\nname: 小猫\n---\n你好');
  assert.equal(next.readRoleContent('小猫'), old.readRoleContent('小猫'));
  assert.deepEqual(next.roleSummaries(), old.roleSummaries());
  next.writeRoleContent('小猫', '修改后的内容');
  old.invalidateRolePresetCache();
  assert.equal(old.readRoleContent('小猫'), '修改后的内容\n');
});

test('QQ quote matching, limits, hidden tags and pacing retain 4.9.10 behavior', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/outbound-reply-pipeline.js') = await bridge(
      root,
      'outbound-reply-pipeline',
    );
    const st = {
      recentMessages: [
        { seq: 1, messageId: '102' },
        { seq: 2, messageId: '103' },
      ],
    };
    const refs = ['1', '103', '104'].map((ref) => mod.lookupLocalMessageByIdOrSeq(st, ref));
    st.recentMessages.push({ seq: 3, messageId: '104' });
    const last = mod.lookupLocalMessageByIdOrSeq(st, '104');
    const rate = [0, 1].map((alreadyStreamedCnt) =>
      mod.evaluateContinuationRateLimit({
        sendTimes: [100, 60099],
        now: 60100,
        maxPerMin: 1,
        requestedCount: 3,
        alreadyStreamedCnt,
      }),
    );
    let sleeps = 0;
    const replies = [['hello'], ['[sleep]'], ['a', 'b', 'c'], ['123456789']].map((rawMessages) =>
      mod.prepareOutboundV2Messages({
        rawMessages,
        st,
        socialV2Cfg: { kaomoji: { enabled: false }, send: { maxMessageChars: 8, burstMaxMessages: 2 } },
        onRawSleepTag: () => sleeps++,
      }),
    );
    const pacing = ['?', '短句', '长句'.repeat(100)].map(mod.computeAdaptiveShortBubbleFactor);
    return { refs, last, rate, replies, pacing, sleeps };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('incoming lookup drops expired and recalled data before committing', async () => {
  for (const root of ['compat', runtimeRoot]) {
    const mod: typeof import('../core/bridge/incoming-preprocess.js') = await bridge(
      root,
      'incoming-preprocess',
    );
    const commits: Array<() => void> = [];
    let writes = 0,
      current = true;
    const expired = await mod.readBefore(
      'intakeQuoteMs',
      Date.now() - 1,
      () => current,
      commits,
      async () => {
        throw Error('expired lookup was started');
      },
    );
    assert.equal(expired, null);
    const stale = await mod.readBefore(
      'intakeQuoteMs',
      Date.now() + 1000,
      () => current,
      commits,
      async ({ effects }) => {
        effects.push(() => writes++);
        current = false;
        return 'stale';
      },
    );
    assert.equal(stale, null);
    assert.equal(commits.length, 0);
    current = true;
    const live = await mod.readBefore(
      'intakeQuoteMs',
      Date.now() + 1000,
      () => current,
      commits,
      async ({ effects }) => {
        effects.push(() => writes++);
        return 'live';
      },
    );
    assert.equal(live, 'live');
    assert.equal(writes, 0);
    commits.forEach((commit) => commit());
    assert.equal(writes, 1);
  }
});

test('extension replies keep mentions, excluded self, and exactly-once history flush', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/incoming-extensions.js') = await bridge(
      root,
      'incoming-extensions',
    );
    const history: unknown[] = [],
      sent: string[] = [];
    const handle = mod.createIncomingExtensions({
      getSelfDisplayName: () => '哈基米',
      getCurrentMode: () => 'reserved2',
      sanitizeDisplayName: (s) => s.trim(),
      recordExtensionHistoryV2: (_, record) => history.push(record),
      sendToQQ: async (_, text) => sent.push(text),
      log: () => {},
      extensionManager: {
        runCommand: async () => null,
        runHook: async () => ({ replies: [{ extensionId: 'x', reply: '收到', recordToHistory: true }] }),
      },
    });
    const run = await handle({
      kind: 'group',
      id: 123,
      event: {
        user_id: 9,
        self_id: 88,
        message: [
          { type: 'at', data: { qq: 88 } },
          { type: 'at', data: { qq: 42 } },
          { type: 'at', data: { qq: 'all' } },
        ],
      },
      cfg: {},
      receivedAt: 123,
      ticket: { replySource: null, admitEpoch: 1 },
      key: 'group:123',
      incomingChannel: 'qq',
      resolvedAtNames: new Map([['42', '张三']]),
      plainContent: '你好',
      textContent: '你好',
      isOwner: false,
      quoteTargetIsSelf: false,
    });
    assert.ok(run);
    assert.equal(history.length, 0);
    run.flushDeferredExtHistory();
    run.flushDeferredExtHistory();
    assert.equal(history.length, 1);
    return {
      history,
      sent,
      mentions: run.buildIncomingMentions(),
      all: run.buildIncomingMentions({ includeSelf: true }),
    };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

const group = (root: string, name: string) =>
  import(pathToFileURL(resolve(root, 'src/group-' + name + '.js')).href);
test('group style entries keep QQ and WeChat separate through migration and review', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'style-round-trip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const create = async (root: string) => {
    const mod: typeof import('../core/group-style.js') = await group(root, 'style');
    return mod.createGroupStyleManager({ stateDir: dir, now: () => 234567 });
  };
  const before = await create('compat');
  for (const scope of ['qq:group:123', 'wechat:group:123'])
    assert.equal(before.addManual({ scope, situation: '道谢', expression: '辛苦啦' }).ok, true);
  const next = await create(runtimeRoot);
  assert.deepEqual(next.list(), before.list());
  const [entry] = next.list({ scope: '123' });
  assert.ok(entry);
  assert.equal(next.setStatus(entry.id, 'approved').ok, true);
  const reload = await create('compat');
  assert.deepEqual(next.getStats(), reload.getStats());
  assert.equal(next.buildPromptInjection('group:123'), reload.buildPromptInjection('group:123'));
  assert.equal(next.buildPromptInjection('wechat:group:123'), '');
});

test('group history indexes and reads 4.9.10 episode data in both directions', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(
      'CREATE TABLE raw_events (id INTEGER PRIMARY KEY,scope TEXT,created_at INTEGER,user_id TEXT,nickname TEXT,is_self INTEGER,text TEXT)',
    );
    const now = Date.UTC(2024, 1, 1, 3);
    const insert = db.prepare('INSERT INTO raw_events VALUES (?,?,?,?,?,?,?)');
    insert.run(1, 'group:123', now - 60_000, '9', '小猫', 0, '约定明天吃蛋糕');
    insert.run(2, 'qq:group:123', now - 30_000, '8', '小狗', 0, '好的');
    const create = async (root: string) => {
      const mod: typeof import('../core/group-episodes.js') = await group(root, 'episodes');
      return mod.createGroupEpisodes(db);
    };
    const old = await create('compat'),
      next = await create(runtimeRoot);
    const original = old.timeline('qq:group:123');
    assert.equal(original.items?.[0]?.count, 2);
    assert.deepEqual(next.timeline('group:123'), original);
    const input = { key: 'group:123', query: '刚刚说了什么？', now, before: now };
    assert.deepEqual(next.recall(input), old.recall(input));
    assert.equal(next.manage({ scope: input.key, id: 1, action: 'pin' }).ok, true);
    assert.equal(old.timeline(input.key).items?.[0]?.pinned, true);
  } finally {
    db.close();
  }
});

test('group cadence, repeat chains and inline voice recognition agree with 4.9.10', async () => {
  const check = async (root: string) => {
    const chat: typeof import('../core/group-enhancements.js') = await group(root, 'enhancements');
    const intel: typeof import('../core/group-intelligence.js') = await group(root, 'intelligence');
    const guard = intel.createBotLoopGuard({ knownBotIds: ['9'] });
    const key = 'group:123',
      now = 700000;
    guard.noteSelfReply(key, now);
    const loop = [1, 2, 3, 4].map((n) => guard.evaluateIncoming(key, { userId: 9, nowMs: now + n }));
    const repeat = chat.createRepeatChainTracker();
    const chain = [1, 2, 1, 2].map((uid) => repeat.observe(key, uid, '好耶', {}, now));
    const voice = await chat.transcribeIncomingVoiceSegments({
      segments: [{ type: 'record', data: { text: '<|zh|> 你好' } }],
      plainContent: '[语音]',
      textContent: '[语音]',
    });
    assert.equal(voice.transcribed, true);
    const recent = Array.from({ length: 61 }, (_, i) => ({ time: now - i, userId: i % 3 }));
    const cadence = intel.computeDynamicGroupCadence(recent, now);
    const quoter = intel.analyzeAddresseeTarget({
      selfUserId: 9,
      replyToUserId: '9',
      recentMessages: recent,
      nowMs: now,
    });
    return { loop, chain, voice, cadence, quoter };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('reserved mode batches messages, flushes summaries and cancels queues when the mode changes', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/social-v1-engine.js') = await bridge(
      root,
      'social-v1-engine',
    );
    const delivered: string[] = [],
      cancelled: string[] = [];
    const key = 'group:123';
    const social: Parameters<typeof mod.createSocialV1Engine>[0]['social'] = {
      states: new Map(),
      recentMessages: new Map(),
      pendingSummaries: new Map(),
      pendingTimers: new Map(),
      silentContext: new Map(),
      silentTurns: new Map(),
      exitingSessions: new Set(),
    };
    const engine = mod.createSocialV1Engine({
      cfg: {},
      social,
      state: { sessions: {} },
      messageMediaStore: new Map(),
      promptQueues: new Map([
        [key, { queue: [{ reject: (err: Error) => cancelled.push(err.message) }] }],
      ]),
      getCurrentMode: () => 'reserved',
      getSelfNickname: () => '小猫',
      getSelfNickCandidates: () => ['小猫'],
      mediaHintFor: () => '',
      randInt: (min) => min,
      boundedTimerDelay: (d) => d,
      currentRoleHint: () => '',
      ensureSession: async () => key,
      deliverPrompt: async (_, prompt) => {
        delivered.push(prompt);
        return { ok: true };
      },
    });
    engine.appendRecentMessage(key, '小明', '你好', '你好');
    engine.appendSummary(key, '小明', '你在吗', '你在吗');
    engine.enterActive(key);
    assert.equal(engine.socialState(key).phase, 'active');
    await engine.flushSummaries(key);
    assert.equal(delivered.length, 1);
    assert.equal(social.pendingSummaries.size, 0);
    const addressed = engine.isDirectAddress('小猫', {}, 'group', key);
    engine.cleanupSocialForModeChange();
    assert.equal(social.states.size, 0);
    assert.equal(cancelled.length, 1);
    return { addressed, delivered, cancelled };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('tabletop sends private cards to their recipient and gives the group a recovery hint on failure', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/incoming-tabletop.js') = await bridge(
      root,
      'incoming-tabletop',
    );
    const sent: Array<[string, string]> = [],
      logged: string[] = [],
      history: string[] = [];
    let flushed = 0;
    const run = mod.createTabletopStage({
      trpgStore: {
        tabletop: {
          handleIncomingMessage: () => ({
            handled: true,
            privateReplies: [{ userId: 77, text: '苹果', isDealCard: true, seatNo: 1 }],
            publicReply: '已发牌',
          }),
        },
      },
      sanitizeDisplayName: (name) => name || '',
      convKey: (kind, id) => kind + ':' + id,
      sendToQQ: async (key, text) => {
        sent.push([key, text]);
        return key.startsWith('group:');
      },
      recordSentMessagesV2: (_, lines) => logged.push(...lines),
      appendActivity: () => {},
      isGroupMutedNow: () => false,
      appendSocialV2Message: (_, __, text) => history.push(text),
      getSocialV2State: () => ({ bootstrapSent: true }),
      saveSocialV2State: () => {},
      scheduleWakeV2: () => {},
    });
    await run({
      buildIncomingMentions: () => [],
      event: { user_id: 77 },
      selfUserId: 111,
      key: 'group:123',
      plainContent: '发牌',
      kind: 'group',
      cfg: {},
      isOwner: false,
      incomingChannel: 'qq',
      currentMode: 'reserved2',
      receivedAt: 1000,
      socialV2: {},
      textContent: '发牌',
      quoteTargetIsSelf: false,
      mediaList: [],
      quotedMessageId: null,
      flushDeferredExtHistory: () => flushed++,
      ticket: { recalled: false },
    });
    assert.equal(flushed, 1);
    assert.deepEqual(sent[0], ['private:77', '苹果']);
    assert.doesNotMatch([...logged, ...history].join(' '), /苹果/);
    assert.match(logged.join(' '), /查词/);
    return { sent, logged, history };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('local sticker bytes, cache invalidation and read-only protection agree with 4.9.10', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'local-stickers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/sticker-library-runtime.js') = await bridge(
      root,
      'sticker-library-runtime',
    );
    const file = resolve(dir, '1_happy.gif');
    writeFileSync(file, 'first');
    const library = mod.createStickerLibraryRuntime({
      cfg: {},
      stickerFile: resolve(dir, 's.json'),
      builtinStickersDir: dir,
      userStickersDir: dir,
      maxMediaBytes: 1024,
      mediaFetchAllowPorts: [],
      getStickerEntries: () => [],
      setStickerEntries: () => {},
      isStickerStoreWritable: () => false,
    });
    const [entry] = library.scanLocalStickerEntries();
    assert.ok(entry);
    const first = await library.readStickerImageBuffer(entry);
    const again = await library.readStickerImageBuffer(entry);
    writeFileSync(file, 'second');
    const changed = await library.readStickerImageBuffer(entry);
    assert.equal(changed.buffer.toString(), 'second');
    assert.throws(() => library.commitStickerEntries([]), { statusCode: 503 });
    return { first, again, changed, meta: mod.parseLocalStickerMeta('hakimi/1_happy.gif') };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('admin commands and console authentication screen retain their 4.9.10 behavior', async () => {
  const check = async (root: string) => {
    const admin: typeof import('../core/bridge/admin-legacy-and-poke.js') = await bridge(
      root,
      'admin-legacy-and-poke',
    );
    const shell: typeof import('../core/bridge/console-shell.js') = await bridge(root, 'console-shell');
    return {
      commands: ['/new', '/model', '/role 猫', '/life on', '/life wrong', 'hello'].map(
        admin.isBuiltinAdminSlashCommand,
      ),
      login: shell.renderConsoleAuthHtml(),
      invalid: shell.renderConsoleAuthHtml('invalid'),
    };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('Bilibili poll runtime keeps the latest 20 comment targets per conversation', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/bili-poll-runtime.js') = await bridge(
      root,
      'bili-poll-runtime',
    );
    const state: Parameters<typeof mod.createBiliPollRuntime>[0]['biliRuntime'] = {
      commentTargets: new Map(),
      running: false,
      busy: false,
      lastPollAt: '',
      lastError: '',
      lastRoamCheckAt: 0,
      timer: null,
    };
    const engine = mod.createBiliPollRuntime({
      STICKER_FILE: '',
      USER_STICKERS_DIR: '',
      BUILTIN_STICKERS_DIR: '',
      getCfg: () => ({ bilibili: { enabled: false, roamEnabled: false } }),
      biliRuntime: state,
      biliClient: { pollNewEvents: async () => ({ dms: [], mentions: [] }) },
      getStickerEntries: () => [],
      mergeLocalStickersIntoLibrary: (list) => list,
      getVisibleStickerEntries: (list) => list,
      triggerBiliRoamShare: async () => {},
      dispatchBiliWakePrompt: async () => {},
      appendActivity: () => {},
      log: () => {},
    });
    for (let i = 0; i < 23; i++) engine.recordBiliCommentTarget('bili-inbox:123', { oid: String(i) });
    engine.recordBiliCommentTarget('bili-inbox:456', { oid: '99' });
    await engine.runBiliPollTickImpl();
    assert.equal(state.commentTargets.get('bili-inbox:123')?.length, 20);
    assert.equal(state.commentTargets.get('bili-inbox:456')?.length, 1);
    return [...state.commentTargets].map(([key, items]) => ({
      key,
      items: items.map((item) => ({ ...item, createdAt: 0 })),
    }));
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('simulated QQ card delivery uses the fallback path once, preserves limits and acknowledges reads', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/voice-and-music-runtime.js') = await bridge(
      root,
      'voice-and-music-runtime',
    );
    const key = 'qq:group:11',
      actions: string[] = [],
      summaries: string[] = [];
    const state = { sendTimes: Array<number>(), wakeConfig: { noActionCount: 1 } };
    const runtime = mod.createVoiceAndMusicRuntime({
      ROOT: '.',
      isOwnerChatSessionKey: () => false,
      getCfg: () => ({ socialV2: { send: { maxSendPerMinute: 3 } } }),
      getState: () => ({ sessions: {} }),
      getMusicClient: () => ({
        resolveSongForShare: async () => ({
          platform: 'qq',
          platformName: 'QQ',
          songId: 123,
          id: '123',
          title: 'fixture',
          artists: 'fixture',
          shareUrl: 'https://example.invalid/fixture',
        }),
      }),
      getBotForKey: () => ({
        call: async (_action, params) => {
          actions.push(String(params.message[0]?.data.type));
          throw Error('offline');
        },
      }),
      getSocialV2State: () => state,
      saveSocialV2State: () => {},
      hasKnownTokenFragment: () => false,
      shouldAuditKey: () => true,
      captureSendGuard: () => () => {},
      sendChainFor: async () => {},
      rememberSendChain: () => {},
      rememberSelfSentMessageId: () => {},
      recordSentMessagesV2: (_, lines) => summaries.push(...lines),
      sendMessagesV2: async (_, lines) => lines,
      getSendToolSucceededSessions: () => new Set(),
      getMarkReadCalledKeys: () => new Set(),
      requestedReadThroughSeqV2: (_, o) => o.throughSeq,
      acknowledgeMessagesV2: (_, seq) => seq,
      isSleepingConfigV2: () => false,
      preSleepWaitBlockedV2: () => false,
      ensureWakeableV2: () => {},
      cancelReplyCheckV2: () => {},
      scheduleReplyCheckV2: () => {},
      sleep: async () => {},
      randInt: (min) => min,
      appendActivity: () => {},
      log: () => {},
    });
    runtime.voiceBudgetCommit(key);
    assert.throws(() => runtime.voiceBudgetCheck(key, { maxPerMinute: 1, maxPerHour: 0 }), {
      statusCode: 429,
    });
    const first = await runtime.shareMusicCardV2(key, 'fixture', { throughSeq: 5, comment: '好听' });
    const second = await runtime.shareMusicCardV2(key, 'fixture');
    assert.equal(first.markedCount, 5);
    assert.deepEqual(actions, ['qq', 'custom', 'custom']);
    await assert.rejects(runtime.shareMusicCardV2(key, 'fixture'), { statusCode: 429 });
    assert.equal(state.sendTimes.length, 3);
    return { first, second, actions, summaries };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('Bilibili cover variants share a delivery chain and respect QQ group aliases', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/aux-runtime-wiring.js') = await bridge(
      root,
      'aux-runtime-wiring',
    );
    const entry = { imageUrl: 'https://example.invalid/fixture', expiresAt: Date.now() + 50000 };
    const pendingRoamCovers = new Map([
      ['group:1', entry],
      ['qq:group:1', entry],
    ]);
    const sent: string[] = [],
      chains: Promise<void>[] = [];
    const runtime = mod.createBiliRoamCoverRuntime({
      biliRuntime: { pendingRoamCovers },
      canonicalV2Key: (key) => key.replace(/^qq:/, ''),
      parsePlatformKey: () => ({ platform: 'qq', bareKey: 'group:1' }),
      sendChainFor: async () => {},
      rememberSendChain: (_, p) => chains.push(p),
      getSendWebImageV2: () => async (key) => sent.push(key),
      log: () => {},
    });
    runtime.queuePendingRoamCoverIfAny('group:1');
    runtime.queuePendingRoamCoverIfAny('qq:group:1');
    await Promise.all(chains);
    assert.equal(sent.length, 1);
    assert.equal(pendingRoamCovers.size, 0);
    return sent;
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('group lookup deduplicates concurrent reads and discards foreign or recalled quotes', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/group-member-reply-resolver.js') = await bridge(
      root,
      'group-member-reply-resolver',
    );
    let names = 0,
      reads = 0;
    const bot = {
      getGroupMemberInfo: async () => {
        names++;
        return { card: '小明' };
      },
      getGroupMemberList: async () => [{ user_id: 9, card: '小明' }],
      getMessage: async (id: number) => {
        reads++;
        return { group_id: 7, message_id: id, sender: { user_id: 9, card: '小明' } };
      },
    };
    const runtime = mod.createGroupMemberAndReplyResolver({
      getBotForKey: () => bot,
      segmentsToText: async () => 'hello',
      extractMediaFromSegments: () => [],
      rememberSeenForwardIds: () => {},
    });
    const requests = await Promise.all([1, 2, 3].map(() => runtime.resolveGroupMemberName(7, 9, 'qq')));
    assert.equal(names, 1);
    const foreign = await runtime.resolveReplyInfo('group', 8, 1000);
    assert.equal(foreign, null);
    const own = await runtime.resolveReplyInfo('group', 7, 1000);
    assert.equal(own?.userId, '9');
    const msg = { seq: 8, messageId: '453', recalled: false };
    const st = { recentMessages: [msg] };
    mod.rememberIncomingRef('group:7', msg);
    assert.equal(mod.canStreamIncomingReply('group:7', st, '453', 8), true);
    assert.equal(mod.canStreamIncomingReply('group:8', st, '453', 8), false);
    msg.recalled = true;
    assert.equal(mod.canStreamIncomingReply('group:7', st, '453', 8), false);
    assert.equal(await runtime.resolveReplyTargetV2(st, 'group', 7, 8), null);
    return { requests, reads, own };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('social-v2 data survives a 4.9.10 to 5.0 round trip with aliases, unread state and scoped prompts', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'social-round-trip-'));
  const globalFlush = globalThis.__qqCatFlushSocialV2State;
  t.after(() => {
    globalThis.__qqCatFlushSocialV2State = globalFlush;
    rmSync(dir, { recursive: true, force: true });
  });
  const socialV2File = resolve(dir, 'social-v2.json'),
    initialPromptsFile = resolve(dir, 'initial-prompts.json');
  const key = 'qq:group:12';
  writeFileSync(
    socialV2File,
    JSON.stringify({
      paused: true,
      conversations: {
        'group:12': {
          recentMessages: [
            {
              text: 'hello',
              seq: 3,
              isSelf: true,
              isOwner: true,
              ownerLabel: '群主',
              forwardIds: ['12345'],
            },
          ],
          unread: [{ text: '未读', seq: 4 }],
          lastUnreadSeq: 4,
          lastReadThroughSeq: 3,
          wakeConfig: { triggers: { probability: 0.08 } },
          agentToken: 'local-placeholder',
          sendTimes: [1, 2, 3],
          memberImpressions: { '42': '熟悉' },
        },
        'group:88': { lastUnreadSeq: 7 },
      },
    }),
  );
  writeFileSync(initialPromptsFile, JSON.stringify({ [key]: '旧提示词' }));
  const open = async (root: string) => {
    const mod: typeof import('../core/bridge/social-v2-persistence.js') = await bridge(
      root,
      'social-v2-persistence',
    );
    type Options = Parameters<typeof mod.createSocialV2Persistence>[0];
    const socialV2: Options['socialV2'] = {
      paused: false,
      conversations: new Map(),
      quarantinedConversations: new Map(),
    };
    const persistence = mod.createSocialV2Persistence({
      cfg: {},
      socialV2,
      socialV2File,
      initialPromptsFile,
      seenForwardIds: new Map(),
      sessionTransportMap: new Map(),
      qqEntityIds: { groups: new Set(['12', '88']), friends: new Set() },
      wechatEntityIds: { groups: new Set(['88']), friends: new Set() },
      seedContactsCacheFromDisk: () => {},
      readJsonSafe: (file) => JSON.parse(readFileSync(file, 'utf8')),
      atomicWriteJson: (file, value) => writeFileSync(file, JSON.stringify(value)),
      canonicalV2Key: (k) => k,
      defaultWakeConfigV2: () => ({ triggers: {} }),
      pickWakeTriggersV2: (triggers) => triggers,
      normalizeSpeakerIdsV2: (ids) => ids || [],
      refreshDefaultWakeConfigV2: () => {},
      rememberAgentToken: () => {},
      ensureWakeableV2: () => {},
      scheduleProactiveCheckV2: () => {},
    });
    persistence.loadSocialV2State();
    persistence.loadInitialPrompts();
    persistence.saveSocialV2State({ immediate: true });
    assert.equal(socialV2.paused, true);
    assert.ok(socialV2.quarantinedConversations.has('group:88'));
    assert.equal(socialV2.conversations.get(key)?.recentMessages[0]?.isOwner, false);
    assert.equal(socialV2.conversations.get(key)?.lastReadThroughSeq, 3);
    assert.equal(socialV2.conversations.get(key)?.unread[0]?.text, '未读');
    return persistence;
  };
  const first = await open('compat');
  const before = first.buildSocialV2SnapshotObject();
  const migrated = await open(runtimeRoot);
  assert.deepEqual(migrated.buildSocialV2SnapshotObject(), before);
  assert.equal(migrated.getInitialPrompt(key)?.text, '旧提示词');
  assert.equal(migrated.setInitialPrompt(key, '新的提示词').ok, true);
  const restored = await open('compat');
  assert.equal(restored.getInitialPrompt(key)?.text, '新的提示词');
  assert.deepEqual(restored.buildSocialV2SnapshotObject(), before);
});

test('QQ burst sends one mention and one reply on the first message and returns partial receipts', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/burst-and-v2-sender.js') = await bridge(
      root,
      'burst-and-v2-sender',
    );
    const calls: unknown[] = [],
      acks: unknown[] = [];
    let pending: Promise<unknown> = Promise.resolve();
    const sender = mod.createBurstAndV2Sender({
      SEND_TIMEOUT_MS: 1000,
      getCfg: () => ({}),
      getSocialV2: () => ({ conversations: new Map() }),
      getBotForKey: () => ({
        sendPrivateMessage: async () => {},
        sendGroupMessage: async () => {},
        call: async (_, params) => {
          calls.push(params);
          if (calls.length === 2) throw Error('offline');
          return { message_id: calls.length };
        },
      }),
      sendChainFor: () => pending,
      sendChainKey: (key) => key,
      rememberSendChain: (_, chain) => (pending = chain),
      runInActiveSendChain: (_, task) => task(),
      captureSendGuard: () => () => {},
      redactKnownTokensOnly: (m) => m,
      hasKnownTokenFragment: () => false,
      escapeCqText: (m) => m,
      withTimeout: async (p) => p,
      lastSendFailed: new Map(),
      trySendGroupForward: async () => false,
      rememberSelfSentMessageId: () => {},
      cancelProactiveCheckV2: () => {},
      markGroupMuted: () => {},
      sleep: async () => {},
      randInt: (a) => a,
      log: () => {},
    });
    const result = await sender.sendMessagesV2(
      'qq:private:42',
      ['第一条', '第二条', '第三条'],
      [0, 0],
      -101,
      9,
      { returnAfterFirst: true, onTextAck: (i, body, id) => acks.push([i, body, id]) },
    );
    await pending;
    assert.equal(calls.length, 3);
    assert.equal(result.tailScheduled, true);
    assert.deepEqual(result.messageIds, ['1']);
    assert.equal(acks.length, 2);
    const timeline = mod.planSocialTimeline('今天天气 好晴朗 https://example.invalid/a?b=c', {
      maxReplyChars: 10,
    });
    return { calls, acks, result, timeline };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('wake priority, follow-up rounds and poke acknowledgement retain legacy semantics', async () => {
  const check = async (root: string) => {
    const mod: typeof import('../core/bridge/wake-scheduler-helpers.js') = await bridge(
      root,
      'wake-scheduler-helpers',
    );
    const priorities = ['private', 'atMention:123', 'timeout', 'unknown'].map((reason) => [
      mod.wakePriorityV2(reason),
      mod.isDirectedWakeReason(reason),
      mod.isTimerWakeReason(reason),
    ]);
    const catchState = {};
    mod.recordCatchReplyParticipant(catchState, 3, 1000);
    const follow = [1, 2, 3, 4, 5, 6].map((i) =>
      mod.evaluateCatchReplyFollowup(catchState, 3, {}, '42', 1000 + i),
    );
    const st = {
      sendTimes: Array<number>(),
      unread: [{ kind: 'poke', sender: '小猫', userId: 7, seq: 1 }],
      recentMessages: Array<{ text?: string }>(),
      lastUnreadSeq: 1,
    };
    const opts = { key: 'qq:group:12', st, v2ToolEnabled: () => true };
    const rejected = await mod.executeControlledPokeBackV2({
      ...opts,
      getBotForKey: () => ({ raw: async () => ({ ok: false }) }),
    });
    assert.equal(st.sendTimes.length, 0);
    assert.equal(st.unread.length, 1);
    const accepted = await mod.executeControlledPokeBackV2({
      ...opts,
      getBotForKey: () => ({ raw: async () => ({ ok: true }) }),
    });
    assert.equal(st.unread.length, 0);
    assert.equal(st.sendTimes.length, 1);
    return { priorities, follow, accepted, rejected, text: st.recentMessages[0]?.text };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('slang entries survive 4.9.10 to 5.0 round trips with private evidence and historical scope repair', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'slang-bridge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = resolve(dir, 'slang.json');
  const load = (root: string): Promise<typeof import('../core/slang-learner.js')> =>
    import(pathToFileURL(resolve(root, 'src/slang-learner.js')).href);
  const old = await load('compat'),
    next = await load(runtimeRoot);
  const entries = old.saveSlang(file, [
    {
      content: 'abc',
      meaning: 'QQ only',
      scope: 'group:32',
      status: 'confirmed',
      evidence: ['legacy', { text: 'saved', custom: 'keep' }],
    },
    { content: 'abc', meaning: 'WeChat only', scope: 'wechat:group:32', status: 'confirmed' },
    { content: 'xyz', meaning: 'private', scope: 'invalid:unknown', status: 'confirmed' },
    { content: 'def', meaning: 'everyone', status: 'confirmed' },
  ]).entries;
  assert.deepEqual(next.loadSlang(file), entries);
  writeFileSync(
    file,
    '\uFEFF' +
      JSON.stringify(
        entries.map((e) => ({ ...e, scope: e.scope === 'group:32' ? 'invalid:qq:group:32' : e.scope })),
      ),
  );
  const fixed = next.loadSlang(file);
  assert.deepEqual(fixed, entries);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), entries);
  for (const key of ['', 'qq:group:32', 'private:32', 'wechat:group:32']) {
    const rendered = next.buildSlangContext(fixed, 8, key);
    assert.equal(rendered, old.buildSlangContext(entries, 8, key));
    assert.equal(rendered.includes('QQ only'), key === 'qq:group:32');
    assert.equal(rendered.includes('WeChat only'), key === 'wechat:group:32');
    assert.equal(rendered.includes('private'), false);
  }
  const messages = [{ sender: 'Test', text: 'abc def newterm', time: 100 }];
  const response =
    'See [1] then [{"content":"abc","source_id":1},{"content":"def","source_id":1},{"content":"newterm","source_id":1},{"content":"absent","source_id":1}]';
  const items = next.parseExtractionJson(response);
  assert.deepEqual(items, old.parseExtractionJson(response));
  const result = next.applySlangExtractionBatch(fixed, items, messages, 'qq:group:32');
  assert.deepEqual(
    [result.added, result.updated, result.researchable.map((e) => e.content)],
    [1, 1, ['newterm']],
  );
  assert.equal(fixed.find((e) => e.scope === 'global')?.count, 0);
  assert.equal(fixed.find((e) => e.scope === 'wechat:group:32')?.count, 0);

  next.saveSlang(file, fixed);
  assert.deepEqual(old.loadSlang(file), fixed);
  writeFileSync(file, '[{');
  const warnings: string[] = [];
  assert.throws(() => next.loadSlang(file, { onCorrupt: (msg) => warnings.push(msg) }));
  assert.equal(warnings.length, 1);
  assert.equal(readFileSync(file, 'utf8'), '[{');
});

test('wake presets preserve counters, respect manual settings and isolate chat platforms', async (t) => {
  const original = globalThis.__qqCatFlushRoleInjectStore;
  t.after(() => {
    globalThis.__qqCatFlushRoleInjectStore = original;
  });
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/social-v2-wake-and-role-helpers.js') = await bridge(
      root,
      'social-v2-wake-and-role-helpers',
    );
    const calls: string[] = [];
    const conversations = new Map<string, import('../core/bridge/social-v2-persistence.js').Live>();
    const helpers = mod.createWakeAndRoleHelpers({
      ROLES_DIR: '',
      ROLE_STATE_FILE: '',
      ROLE_INJECT_FILE: '',
      SESSION_WAKE_PRESETS: { at_only: { atMention: true, proactiveDisabled: true } },
      getCfg: () => ({
        socialV2: {
          wake: {
            defaultMode: 'active',
            recommendedProbability: 0.1,
            sessionWakeOverrides: {
              'qq:group:5': { preset: 'at_only', maxWakePerHour: 300, probability: 1 },
            },
          },
        },
      }),
      getSocialV2: () => ({ conversations }),
      seenForwardIds: new Map(),
      forwardMediaRefs: new Map(),
      getRoleInjectMaxChars: () => 1000,
      sanitizeForwardId: String,
      canonicalV2Key: (key) => key,
      parsePlatformKey: (key) => {
        const [id, kind, platform] = key.split(':').reverse();
        return { id: id!, kind: kind!, platform: platform ?? 'qq', explicit: !!platform };
      },
      resolveSessionPlatform: () => null,
      normalizeOwnerProactiveState: () => ({
        lastChatTime: 0,
        unansweredProactiveCount: 0,
        consecutiveSilentCount: 0,
        isSleeping: false,
        wakeUpAt: 0,
        morningAlarmSent: false,
        tempActiveUntil: 0,
        proactiveNextAt: 0,
        ownerGoodnightAt: 0,
        lastBotSlotAdjustNote: '',
        eventAlarms: [],
        logs: [],
      }),
      rememberAgentToken: () => {},
      saveSocialV2State: () => calls.push('save'),
      cancelReplyCheckV2: () => calls.push('reply'),
      cancelProactiveCheckV2: () => calls.push('proactive'),
      scheduleProactiveCheckV2: () => {},
      setupSleepTimerV2: () => {},
      selectHybridMemories: (items) => items,
      sanitizeUntrustedText: String,
      readRoleState: () => ({}),
      resolveSessionRole: () => null,
      sanitizeRoleName: String,
      selectRoleText: String,
      truncateText: (s, n) => s.slice(0, n),
      atomicWriteJson: () => {},
    });
    const st = helpers.getSocialV2State('qq:group:5');
    st.pendingWakeReasons = [
      { reason: 'nameMention' },
      { reason: 'atMention' },
      { reason: 'fact_check' },
    ];
    st.wakeConfig.wakeCount = 7;
    assert.equal(helpers.applySessionWakeOverrideNowV2('qq:group:5'), true);
    assert.equal(st.wakeConfig.maxWakePerHour, 200);
    assert.equal(st.wakeConfig.wakeCount, 7);
    assert.equal(st.wakeConfig.triggers.probability, 0);
    assert.deepEqual(
      st.pendingWakeReasons.map((m) => m.reason),
      ['atMention', 'fact_check'],
    );
    assert.equal(helpers.findSocialV2StateReadOnly('group:5'), st);
    const wx = helpers.getSocialV2State('wechat:group:5');
    assert.equal(helpers.findSocialV2StateReadOnly('group:5'), null);
    assert.equal(helpers.findSocialV2StateReadOnly('wechat:group:5'), wx);
    wx.wakeConfig.confirmedBy = 'set_wake_config_admin';
    wx.wakeConfig.triggers.probability = 0.85;
    assert.equal(helpers.refreshDefaultWakeConfigV2(wx, 'wechat:group:5'), false);
    assert.equal(wx.wakeConfig.triggers.probability, 0.85);
    return {
      calls,
      wake: { ...st.wakeConfig, confirmedAt: 0 },
      other: wx.wakeConfig,
      ids: helpers.normalizeSpeakerIdsV2('7 7 0 001 16 -3 21'),
    };
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('bridge lifecycle uses one shutdown sequence and accepts both sticker image storage shapes', async () => {
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/lifecycle-and-whale-wiring.js') = await bridge(
      root,
      'lifecycle-and-whale-wiring',
    );
    const calls: string[] = [];
    const stop = mod.createGracefulShutdownController({
      getStopHooks: () => [
        () => {
          calls.push('stop');
          throw Error('expected');
        },
        async () => {
          await Promise.resolve();
          calls.push('flush');
        },
      ],
      closeConsoleServers: () => {
        calls.push('console');
      },
      closeRuntimeDb: () => {
        calls.push('db');
      },
      saveState: () => {
        calls.push('save');
      },
      releaseLock: () => {
        calls.push('lock');
      },
      exitFn: (code) => calls.push('exit ' + code),
    });
    const first = stop.exitBridgeGracefully();
    assert.equal(first, stop.exitBridgeGracefully());
    await first;
    assert.deepEqual(calls, ['stop', 'flush', 'console', 'db', 'save', 'lock', 'exit 0']);
    const entry = { id: 'sticker', file: 'local://abc.webp?source=test' };
    const buffer = Buffer.from([1, 2, 3]);
    const current = await mod.resolveWhaleStickerBuffer({
      stickerId: 's',
      getStickerImageData: async () => ({ entry, buffer }),
    });
    const legacy = await mod.resolveWhaleStickerBuffer({
      stickerId: 's',
      getStickerImageData: async () => entry,
      readStickerImageBuffer: async () => ({ buffer }),
    });
    assert.deepEqual(current, legacy);
    assert.equal(legacy?.ext, '.webp');
    const resolver = mod.createAgySessionResolvers({
      reverse: new Map([['sid', 'qq:group:2']]),
      isGroupSessionKey: (k) => k.includes('group:'),
      getCfg: () => ({ socialV2: { fastPath: { scopedReadOnlyMcp: true } } }),
    });
    assert.equal(resolver.resolveMcpProfile('sid'), 'group_readonly');
    assert.equal(resolver.resolveMcpProfile('whale-wx:vision'), '');
    return { current, calls };
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('media pipeline keeps legacy media keys, per-platform isolation and cancellation', async () => {
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/media-pipeline.js') = await bridge(root, 'media-pipeline');
    const store = new Map([['group:7', new Map([[5, [{ kind: 'image', file: 'old.jpg' }]]])]]);
    const cfg = { socialV2: { media: { maxCount: 2 } } };
    const pipeline = mod.createMediaPipeline({
      getCfg: () => cfg,
      getCurrentMode: () => 'reserved2',
      getBot: () => null,
      getSocialV2: () => ({ conversations: new Map() }),
      getSocialV2State: () => null,
      getMessageMediaStore: () => store,
      extractMediaFromSegments: () => [],
    });
    assert.equal(pipeline.findMessageMedia('qq:group:7', '5')[0]?.file, 'old.jpg');
    assert.deepEqual(pipeline.findMessageMedia('wechat:group:7', '5'), []);
    const cancelled = await pipeline.fetchOneBotAvBuffer(
      { kind: 'audio', base64: 'YWJj' },
      { signal: AbortSignal.abort() },
    );
    assert.ok('aborted' in cancelled && cancelled.aborted);
    assert.equal(pipeline.MAX_MEDIA_COUNT, 2);
    cfg.socialV2.media.maxCount = 1;
    assert.equal(pipeline.MAX_MEDIA_COUNT, 1);
    const data = await pipeline.fetchMediaData([
      { kind: 'face', faceId: 4 },
      { kind: 'image', _displayIndex: 9 },
    ]);
    assert.deepEqual(
      data.map((item) => item.index),
      [1, 9],
    );
    const fake = Buffer.alloc(30);
    fake.write('RIFF');
    fake.write('WEBPVP8X', 8);
    fake.writeUIntLE(639, 24, 3);
    fake.writeUIntLE(479, 27, 3);
    assert.deepEqual(mod.getImageDimensions(fake), { width: 640, height: 480 });
    return {
      cancelled,
      data,
      limits: mod.computeAdaptiveInlineMediaLimits({
        visualCount: 3,
        remainingCount: 2,
        remainingTotalBytes: 60000,
      }),
    };
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('bootstrap state, role overrides and configuration snapshots round-trip in both directions', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'bridge-bootstrap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const load = async (root: string) => {
    const mod: typeof import('../core/bridge/bootstrap-fs-and-lock.js') = await bridge(
      root,
      'bootstrap-fs-and-lock',
    );
    type Opts = Parameters<typeof mod.createBootstrapFsAndLockManager>[0];
    let state: ReturnType<Opts['getState']> = {
      sessions: { 'group:7': 'session7' },
      sessionPolicies: { 'group:7': { enabled: true } },
    };
    const manager = mod.createBootstrapFsAndLockManager({
      ROOT: dir,
      CODE_ROOT: dir,
      STATE_DIR: dir,
      PLUGIN_VERSION: 'fixture',
      STATE_FILE: resolve(dir, 'sessions.json'),
      ROLE_STATE_FILE: resolve(dir, 'role.json'),
      ACTIVITY_LOG: resolve(dir, 'a.log'),
      BRIDGE_LOG: resolve(dir, 'b.log'),
      getRolesDir: () => dir,
      canonicalV2Key: (key) => key,
      redactSensitiveText: String,
      setStateDirHardened: () => {},
      getState: () => state,
      setState: (value) => {
        state = value;
      },
    });
    return { mod, manager, state: () => state };
  };
  const old = await load('compat'),
    next = await load(runtimeRoot);
  writeFileSync(resolve(dir, 'friend.md'), 'test');
  old.manager.writeRoleState('friend', 'silent', { 'qq:group:1': 'friend' });
  old.manager.saveState();
  next.manager.loadState();
  assert.deepEqual(next.state(), old.state());
  assert.deepEqual(next.manager.readRoleState(), old.manager.readRoleState());
  next.manager.setSessionRoleOverride('desktop:pet', 'builtin:hakimi');
  assert.equal(old.manager.resolveSessionRole('desktop:pet'), null);
  const file = resolve(dir, 'config.json');
  const snapshots: string[] = [];
  try {
    next.mod.registerConfigSnapshotHook(file, (_fp, reason) => {
      snapshots.push(reason);
    });
    next.mod.atomicWriteJson(file, { enabled: true });
    next.manager.saveState();
    assert.deepEqual(snapshots, ['auto_save']);
    assert.deepEqual(old.mod.readConfigObject(file), { enabled: true });
  } finally {
    next.mod.registerConfigSnapshotHook('', null);
  }
  next.manager.acquireLock();
  assert.equal(readFileSync(next.manager.LOCK_FILE, 'utf8'), String(process.pid));
  next.manager.releaseLock();
  assert.throws(() => readFileSync(next.manager.LOCK_FILE), { code: 'ENOENT' });
});

test('4.9.10 configuration defaults, explicit overrides, permissions and incoming media remain compatible', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'bridge-settings-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/config-and-token-guard.js') = await bridge(
      root,
      'config-and-token-guard',
    );
    const guard = mod.createConfigAndTokenGuard({
      ROOT: dir,
      safeResolveAgyBinary: () => '',
      setRoleInjectMaxChars: () => {},
      log: () => {},
    });
    const configs = [];
    for (const raw of [
      {},
      {
        ownerQQ: '123',
        adminQQs: ['123', '456', 'qq:private:456'],
        role: { injectEveryNWakes: 4 },
        security: { allowedExternalMcpServers: ['a', 'a', 'tool'] },
        socialV2: {
          wake: { recommendedProbability: 0.08, messageMergeWaitMs: 1000 },
          send: { gapBaseMs: 800 },
          sticker: { collect: { enabled: false } },
        },
      },
      {
        wechat: { enabled: true, ownerWechatId: 'wechat:private:555' },
        socialV2: {
          activePreset: 'custom',
          wake: { recommendedProbability: 0.08 },
          memoryV2: { linkedGroups: ['group:7'] },
          fastPath: { directAtTurbo: false },
        },
      },
    ]) {
      writeFileSync(resolve(dir, 'config.json'), JSON.stringify(raw));
      configs.push(guard.loadConfig());
    }
    const acl = {
      ownerQQ: 123,
      allow: { groups: ['qq:group:7'] },
      deny: { private: ['qq:private:123'] },
    };
    assert.equal(guard.allowed('private', 123, acl, 'qq'), false);
    assert.equal(guard.allowed('group', 7, acl, 'qq'), true);
    assert.equal(guard.allowed('group', 7, acl, 'wechat'), false);
    return {
      configs,
      media: guard.extractMediaFromSegments([
        { type: 'file', data: { name: 'music.mp3' } },
        { type: 'mface', data: { emoji_id: 'a' } },
        { type: 'video', data: { file_id: 123 } },
      ]),
    };
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('contact cache keeps platform evidence after pausing a source, and concurrent session creation is deduplicated', async (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), 'contacts-cross-platform-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/contacts-and-session-runner.js') = await bridge(
      root,
      'contacts-and-session-runner',
    );
    type Options = import('../core/bridge/contacts-and-session-runner.js').ContactsOptions;
    const cache: Options['memContactsCache'] = {
      at: 0,
      hydrated: false,
      friends: [],
      groups: [],
      friendMap: new Map(),
      groupMap: new Map(),
      friendPlatformMap: new Map(),
      groupPlatformMap: new Map(),
      dismissedFriendUids: new Set(),
      quarantinedContacts: [],
    };
    const entities = () => ({ groups: new Set<string>(), friends: new Set<string>() });
    const state: ReturnType<Options['getState']> = { sessions: {}, sessionPolicies: {} };
    const reverse = new Map<string, string>();
    let created = 0;
    const mockApi: ReturnType<Options['getApi']> = {
      workspace: {
        create: async () => ({
          result: { ok: true, value: { created: false, workspace: { workspaceId: 'w' } } },
        }),
        rename: async () => {},
        archiveSession: async () => {},
      },
      sessions: {
        create: async () => {
          created++;
          return { result: { ok: true, value: { sessionId: 'qqb-g-5' } } };
        },
        selectModel: async (opts) => ({ result: { ok: true, value: { selected: opts } } }),
      },
      events: { follow: () => {} },
    };
    const snapshots: object[] = [];
    const runnerConfig: ReturnType<Options['getCfg']> = { agentPreset: 'qq-chat' };
    const runner = mod.createContactsAndSessionRunner({
      ROOT: dir,
      CODE_ROOT: dir,
      STATE_DIR: dir,
      CONTACTS_CACHE_FILE: resolve(dir, 'contact.json'),
      WECHAT_ID_MAP_FILE: '',
      DSH_CONTROL_TIMEOUT_MS: 500,
      BOUND_SESSION_ID_RE: /^qqb-/,
      getCfg: () => runnerConfig,
      getState: () => state,
      getApi: () => mockApi,
      getBot: () => {
        throw Error('no network');
      },
      getWechatBot: () => null,
      getWechatLauncher: () => null,
      getConsoleServerRef: () => null,
      getCurrentMode: () => 'chat',
      getDshPresetIds: () => ['qq-chat'],
      getSessionEpoch: () => 1,
      getModelSelectionEpoch: () => 1,
      getSocialV2: () => ({ conversations: new Map() }),
      sqliteMemory: { getMemberDetail: () => null, getOverview: () => null },
      reverse,
      sessionPromises: new Map(),
      modelAppliedSessions: new Map(),
      sessionTransportMap: new Map(),
      qqEntityIds: entities(),
      wechatEntityIds: entities(),
      wechatHealth: {
        connected: false,
        accountOnline: null,
        selfId: '',
        nickname: '',
        lastPacketAt: 0,
        lastError: '',
      },
      onebotHealth: {
        lastPacketAt: 0,
        lastPacketKind: '',
        good: null,
        goodSource: '',
        goodError: '',
        goodCheckedAt: 0,
      },
      memContactsCache: cache,
      readJsonSafe: (_file, fallback) => fallback,
      atomicWriteJson: (_file, data) => snapshots.push(data),
      withTimeout: (promise) => promise,
      encodeSelfKey: () => 'qqb-g-5',
      modePreset: () => 'qq-chat',
      sessionPolicy: () => 'p',
      isSessionAllowedInCurrentMode: () => true,
      isCurrentSession: (key, id) => state.sessions[key] === id,
      retireSession: () => {},
      saveState: () => {},
      hasKnownTokenFragment: () => false,
      shouldAuditKey: () => false,
      sendToQQ: async () => {},
      handleIncoming: async () => {},
      sleep: async () => {},
      appendActivity: () => {},
      log: () => {},
    });
    const legacyDir = resolve(dir, 'sidecars', 'wechat-bridge');
    const legacyPath = resolve(legacyDir, 'bridge.mjs');
    const tsPath = resolve(dir, 'src', 'v5', 'wechat-bridge.js');
    const { mkdirSync } = await import('node:fs');
    if (root === runtimeRoot) {
      mkdirSync(resolve(dir, 'src', 'v5'), { recursive: true });
      writeFileSync(tsPath, '');
      const standalone = runner.resolveWechatLauncherConfig(3111);
      assert.ok(standalone.args.includes(tsPath));
      assert.equal(standalone.cwd, resolve(dir, 'src', 'v5'));
      assert.equal(standalone.enabled, false);
      runnerConfig.wechat = { enabled: true, autoStart: true, desktopBridge: 'legacy' };
      const auto = runner.resolveWechatLauncherConfig(3111);
      assert.ok(auto.args.includes(tsPath));
      assert.equal(auto.enabled, true);
      mkdirSync(legacyDir, { recursive: true });
      writeFileSync(legacyPath, 'export const WECHAT_BRIDGE_V5 = true;\n');
      assert.ok(runner.resolveWechatLauncherConfig(3111).args.includes(tsPath));
      assert.equal(runnerConfig.wechat.desktopBridge, 'legacy');
      runnerConfig.wechat = { launcher: { executablePath: 'custom-bridge', args: '--custom' } };
      assert.equal(runner.resolveWechatLauncherConfig().args, '--custom');
      delete runnerConfig.wechat;
    }
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(legacyPath, '');
    const oldLaunch = runner.resolveWechatLauncherConfig(3111);
    assert.ok(oldLaunch.args.includes('bridge.mjs'));
    if (root === runtimeRoot) {
      const boot: typeof import('../core/bridge/bootstrap-fs-and-lock.js') = await bridge(
        root,
        'bootstrap-fs-and-lock',
      );
      const enabled = boot.normalizeWechatConfig({
        enabled: true,
        autoStart: true,
        desktopBridge: 'typescript',
      });
      runnerConfig.wechat = boot.normalizeWechatConfig({ watch: '测试群' }, enabled);
      const fresh = runner.resolveWechatLauncherConfig(3111);
      assert.equal(fresh.enabled, true);
      assert.ok(fresh.args.includes('wechat-bridge.js'));
      assert.ok(fresh.args.includes('ws://127.0.0.1:3111/onebot/v11/wechat'));
      assert.ok(fresh.args.includes('--watch 测试群'));
      runnerConfig.wechat = boot.normalizeWechatConfig({ desktopBridge: 'legacy' }, enabled);
      assert.ok(runner.resolveWechatLauncherConfig().args.includes('bridge.mjs'));
      runnerConfig.wechat = boot.normalizeWechatConfig(
        { launcher: { executablePath: 'custom-bridge', args: '--custom' } },
        enabled,
      );
      assert.equal(runner.resolveWechatLauncherConfig().args, '--custom');
      delete runnerConfig.wechat;
    }
    runner.applyContactsSnapshotImpl({
      groups: [
        { group_id: 5, group_name: 'OnlyQQ', platform: 'qq' },
        { group_id: 5, group_name: 'OnlyWX', platform: 'wechat' },
      ],
    });
    assert.equal(runner.resolveSessionPlatform('group:5').ok, false);
    assert.equal(runner.resolveSessionDisplayMetaImpl('qq:group:5').displayName, 'OnlyQQ');
    assert.equal(runner.resolveSessionDisplayMetaImpl('wechat:group:5').displayName, 'OnlyWX');
    assert.equal(runner.setContactsCachePaused('wechat', 'groups', true).cleared, 1);
    assert.equal(runner.resolveSessionPlatform('group:5').ok, false);
    assert.equal(runner.resolveSessionDisplayMetaImpl('qq:group:5').displayName, 'OnlyQQ');
    const ids = await Promise.all([
      runner.ensureSession('qq:group:5'),
      runner.ensureSession('qq:group:5'),
    ]);
    assert.equal(created, 1);
    assert.deepEqual(ids, ['qqb-g-5', 'qqb-g-5']);
    return { state, reverse, groups: cache.groups, count: snapshots.length };
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('wake snapshot read cursors cannot skip unseen rows or mark new arrivals as read', async () => {
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/social-v2-snapshot-and-notices.js') = await bridge(
      root,
      'social-v2-snapshot-and-notices',
    );
    const unused = (): never => {
      throw Error('unexpected side effect');
    };
    const cursor = mod.createSnapshotAndNoticesRuntime({
      STATE_DIR: '',
      SEND_TIMEOUT_MS: 100,
      getCfg: unused,
      getCurrentMode: unused,
      getSocialV2: unused,
      getSelfUserId: unused,
      getSelfDisplayName: unused,
      getBot: unused,
      getBotForKey: unused,
      getJoinRequestManager: unused,
      wechatHealth: {},
      sqliteMemory: { recordEvent: unused, getMemberDetail: unused, applyAffectionDelta: unused },
      semanticAux: { evaluateAffectionWithLlm: unused },
      companionState: { nudgeMood: unused },
      extensionManager: null,
      factCheckStore: { saveRecord: unused },
      pendingFactCheckByKey: new Map(),
      groupWelcomeTracker: { evaluate: unused },
      parsePlatformKey: unused,
      isGroupSessionKey: unused,
      convKey: unused,
      canonicalV2Key: unused,
      allowed: unused,
      modeAllowed: unused,
      shouldBlockSilentReply: unused,
      getSocialV2State: unused,
      saveSocialV2State: unused,
      isOwnerQqSessionKey: unused,
      onOwnerPrivateIncomingV2: unused,
      onOwnerPrivateSentV2: unused,
      recordSmartChimeReply: unused,
      redactKnownTokensOnly: unused,
      resolveSessionRole: unused,
      clearSocialV2Timers: unused,
      cancelSocialTimers: unused,
      drainPromptQueue: unused,
      resolveGroupMemberName: unused,
      sanitizeDisplayName: unused,
      appendSocialV2Message: unused,
      scheduleWakeV2: unused,
      captureSendGuard: unused,
      text: unused,
      withTimeout: unused,
      rememberSelfSentMessageId: unused,
      describeAge: unused,
      compactModelMessage: unused,
      findMessageMedia: unused,
      fetchMediaData: unused,
      v2ToolEnabled: unused,
      suggestQuietMsV2: unused,
      isLiftBanEvent: unused,
      shouldWelcomeGroupSession: unused,
      appendActivity: unused,
      log: unused,
    });
    const st = {
      lastUnreadSeq: 105,
      lastReadThroughSeq: 0,
      unread: [{ seq: 101 }, { seq: 102 }, { seq: 104 }, { seq: 105 }],
      modelSeenSeqs: new Set<number>(),
    };
    assert.equal(cursor.readThroughSeqV2(st), 100);
    assert.equal(cursor.noteModelMessagesV2(st, [{ seq: 102 }, { seq: 104 }]), 100);
    assert.throws(() => cursor.requestedReadThroughSeqV2(st, { throughSeq: 104 }, true), {
      statusCode: 400,
    });
    assert.equal(cursor.noteModelMessagesV2(st, [{ seq: 101 }]), 104);
    const through = cursor.requestedReadThroughSeqV2(st, { throughSeq: 104 }, true);
    st.unread.push({ seq: ++st.lastUnreadSeq });
    assert.equal(cursor.acknowledgeMessagesV2(st, through), 3);
    assert.deepEqual(st.unread, [{ seq: 105 }, { seq: 106 }]);
    return st;
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

async function makeMux(root: string) {
  const mod: typeof import('../core/bridge/mux-pending-and-notices.js') = await bridge(
    root,
    'mux-pending-and-notices',
  );
  const intake: typeof import('../core/bridge/message-intake.js') = await bridge(root, 'message-intake');
  type Ports = Parameters<typeof mod.createMuxPendingAndNoticeHelpers>[0];
  const key = 'qq:group:42';
  const row = { seq: 7, messageId: '305', text: '旧消息', plain: '旧消息', forwardIds: ['f1', 'f2'] };
  const signal = intake.watchWakeMessages([row]);
  const state: ReturnType<Ports['getSocialV2State']> = {
    lastAiReplyAt: 0,
    lastActionAt: 0,
    wakeConfig: { noActionCount: 0, triggers: {} },
    recentMessages: [row],
    unread: [row],
  };
  const unused = (): never => {
    throw new Error('unexpected dependency');
  };
  const out: string[] = [],
    responses: unknown[] = [];
  const media = new Map([
    ['305', true],
    ['7', true],
    ['901', true],
  ]);
  const forwards = new Set(['f1', 'f2', 'f3']);
  const leases = new Map([[key, { expiresAt: 100 }]]);
  const pending: Ports['pending'] = new Map();
  const learnerWaiters: Ports['learnerWaiters'] = new Map();
  const cache = new Map([
    [key + ':2', 'mine'],
    ['wechat:group:42:2', 'theirs'],
  ]);
  const ports: Ports = {
    ownerContext: {
      isTargetKey: () => true,
      getActiveScopeId: () => key,
      filterMessagesForScope: (_, rows) => rows,
    },
    APPROVE_WORDS: ['yes'],
    REJECT_WORDS: ['no'],
    SILENT_MARKER: 'silent',
    getCfg: () => ({ questionTimeoutMs: 30000 }),
    getApi: () => ({
      events: { follow: unused, mux: unused },
      respond: async (input) => {
        responses.push(input);
        if (responses.length === 1) throw new Error('offline');
      },
    }),
    getCurrentMode: () => 'reserved2',
    getSocialV2: () => ({ paused: false, conversations: new Map([[key, state]]) }),
    getSlangEntries: () => [],
    reverse: new Map([['s', key]]),
    pending,
    learnerSessions: new Set(['l']),
    learnerCollectors: new Map(),
    learnerWaiters,
    replyInfoCache: cache,
    messageMediaStore: new Map([[key, media]]),
    seenForwardIds: new Map([[key, forwards]]),
    markReadCalledKeys: new Set(),
    wakeConfigUpdatedKeys: new Set(),
    wakeConfigMissCount: new Map(),
    pendingWakeKeys: new Set(),
    activeTurnReadOnlyLeases: leases,
    hostLookupUsedKeys: new Set(),
    sqliteMemory: null,
    withTimeout: unused,
    convKey: (kind, id, platform) => [platform, kind, id].join(':'),
    canonicalV2Key: (v) => v,
    saveSocialV2State: () => {},
    getSocialV2State: () => state,
    sendToQQ: async (_, msg) => out.push(msg),
    sendBurstToQQ: unused,
    planSocialTimeline: unused,
    lastSendSucceeded: unused,
    isCurrentSession: () => true,
    v2SessionAllowed: () => true,
    shouldBlockSilentReply: () => false,
    shouldAuditKey: () => false,
    hasKnownTokenFragment: unused,
    redactSensitiveText: unused,
    readThroughSeqV2: () => 7,
    acknowledgeMessagesV2: unused,
    ensureWakeableV2: unused,
    recordSentMessagesV2: unused,
    armPendingWakeLease: () => {},
    disarmPendingWakeLease: unused,
    deliverPrompt: async (_, text) => {
      out.push(text);
    },
    buildWakeReminderPromptV2: unused,
    defaultWakeConfigV2: unused,
    replayPendingWakeReasonsV2: unused,
    onOwnerProactiveTurnEndedV2: unused,
    isSilentMarker: unused,
    isSocialEnabled: unused,
    socialState: unused,
    isTimerWakeReason: unused,
    reportTurnFailure: unused,
    resetThinkingGuardWakeConfig: unused,
    isInternalSummaryOutput: unused,
    interceptOwnerCooldowns: new Map(),
    appendActivity: unused,
    log: () => {},
  };
  return {
    key,
    state,
    pending,
    learnerWaiters,
    signal,
    out,
    responses,
    cache,
    media,
    forwards,
    leases,
    unused,
    ports,
    ...mod.createMuxPendingAndNoticeHelpers(ports),
  };
}

test('mux recall cancels work and clears only the matching conversation and media', async () => {
  const run = async (root: string) => {
    const m = await makeMux(root);
    assert.equal(
      m.handleRecallNotice({ notice_type: 'group_recall', group_id: 42, message_id: 305 }),
      true,
    );
    assert.equal(m.signal?.aborted, true);
    assert.equal(m.state.unread[0]?.text, '[该消息已被撤回]');
    assert.deepEqual([...m.media.keys()], ['901']);
    assert.deepEqual([...m.forwards], ['f3']);
    assert.deepEqual([...m.cache.keys()], ['wechat:group:42:2']);
    return m.state;
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('mux owner approval survives failed submission and learner deltas resolve in order', async () => {
  const run = async (root: string) => {
    const m = await makeMux(root);
    await m.handleMuxControlRequestFrame(
      { rpcId: 'r' },
      { type: 'approval/requested', clientId: 'c', eventId: 1, sessionId: 's', toolName: 'test' },
    );
    const entry = m.pending.get(m.key);
    assert.ok(entry);
    try {
      await m.handlePendingAnswer(entry, 'yes', m.key, false);
      assert.equal(m.responses.length, 0);
      await m.handlePendingAnswer(entry, 'yes', m.key, true);
      assert.equal(m.pending.get(m.key), entry);
      await m.handlePendingAnswer(entry, 'yes', m.key, true);
      assert.equal(m.pending.has(m.key), false);
    } finally {
      clearTimeout(entry.timer);
    }
    const parts: string[] = [];
    m.learnerWaiters.set('l', [
      { resolve: (s) => parts.push(s), reject: m.unused, onDelta: (e) => parts.push(e.fullText) },
    ]);
    for (const event of [
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'assistant/text_delta', data: { turn: 1, delta: '你' } },
      { type: 'assistant/text_delta', data: { turn: 1, delta: '好' } },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ]) {
      assert.equal(m.handleLearnerSessionEvent({ sessionId: 'l', event }), true);
    }
    assert.deepEqual(parts, ['你', '你好', '你好']);
    assert.equal(m.learnerWaiters.size, 0);
    return [m.responses, m.out, parts];
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('fast history lookup renews an existing lease before handing off to the continuation', async () => {
  const m = await makeMux(runtimeRoot);
  const started = Date.now();
  const sent = new Set(['s']);
  const result = await m.handleFastSilentOrLookupEnvelope({
    frame: { sessionId: 's', event: { type: 'turn/end', data: { turn: 1 } } },
    key: m.key,
    fastEnv: { kind: 'lookup', lookupType: 'history', query: '旧消息' },
    stFast: m.state,
    nowFast: started,
    sendToolSucceededSessions: sent,
    isSleepingConfigV2: m.unused,
    preSleepWaitBlockedV2: m.unused,
    requestedReadThroughSeqV2: m.unused,
    cancelReplyCheckV2: m.unused,
    scheduleReplyCheckV2: m.unused,
    v2TurnStartAt: new Map(),
    collectors: new Map(),
    turnLeaseNoted: new Set(),
    pendingSendToolCalls: new Map(),
    toolCallNames: new Map(),
  });
  assert.equal(result.continuingLookup, true);
  assert.ok((m.leases.get(m.key)?.expiresAt ?? 0) > started);
  assert.equal(sent.size, 0);
  assert.match(m.out[0] ?? '', /旧消息/);
});

test('wake triggers preserve post-mute mention policy and separate owner and passive rate limits', async () => {
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/wake-scheduler-runtime.js') = await bridge(
      root,
      'wake-scheduler-runtime',
    );
    const { parsePlatformKey, isPrivateSessionKey } = await import('../core/platform-key.js');
    type Ports = Parameters<typeof mod.createWakeTriggerAndDigestHelpers>[0];
    const key = 'qq:group:12',
      owner = 'qq:private:22';
    const now = 300000;
    const st: ReturnType<Ports['getSocialV2State']> = {
      agentToken: 'test',
      wakeTimes: [now - 55000, now - 8000, now - 4000, now - 3000, now - 1000],
      postMuteWaitExplicitAt: true,
      pendingWakeFirstAt: 0,
      pendingWakeDeadlineAt: 0,
      pendingWakeImmediateDeadlineAt: 0,
      pendingWakeReason: null,
      recentMessages: [],
      unread: [],
      lastUnreadSeq: 0,
      wakeConfig: { triggers: { atMention: true, anyMessage: true, nameMention: true } },
    };
    const saves: string[] = [];
    const h = mod.createWakeTriggerAndDigestHelpers({
      cfg: { socialV2: { wake: { maxWakePerMinute: 1 } } },
      isGroupMutedNow: () => false,
      getSelfUserId: () => 42,
      hasAtAllWithoutExplicitSelf: () => false,
      saveSocialV2State: ({ key }) => {
        saves.push(key);
      },
      resolveSessionWakeOverrideV2: () => null,
      getSelfNickCandidates: () => ['猫猫'],
      isOwnerUser: () => false,
      isDirectedAtAi: () => false,
      confirmedSlangListV2: () => [],
      buildV2TargetTokenHeader: () => '',
      resolveSessionRole: () => 'cat',
      selfIdentityTextV2: () => '',
      getSocialV2State: () => st,
      isOwnerPrivateSessionKey: (k) => k === owner,
      checkOwnerChat: (k) => k === owner,
      parsePlatformKey,
      isPrivateSessionKey,
      log: () => {},
    });
    const normal = () =>
      h.evaluateWakeTriggerV2(key, st, { message: '猫猫' }, 'group', '猫猫', '猫猫', false);
    assert.equal(normal(), null);
    assert.equal(
      h.evaluateWakeTriggerV2(
        key,
        st,
        { message: [{ type: 'at', data: { qq: 42 } }] },
        'group',
        '',
        '',
        false,
      ),
      'atMention',
    );
    assert.equal(normal(), 'nameMention');
    assert.deepEqual(saves, [key]);
    const ownerCheck = h.wakeRateLimitV2(owner, 'private', st, now);
    const passive = h.wakeRateLimitV2(key, 'anyMessage', st, now);
    assert.equal(ownerCheck.waitMs, 0);
    assert.equal(passive.waitMs, 5500);
    return [ownerCheck, passive, h.buildWakeReminderPromptV2(key), h.hashDietTextSig('测试😺')];
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('owner alarms share one timer across QQ and WeChat and preserve retries when offline', async () => {
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/owner-proactive-scheduler.js') = await bridge(
      root,
      'owner-proactive-scheduler',
    );
    const { boundedTimerDelay, convKey }: typeof import('../core/bridge/bootstrap-fs-and-lock.js') =
      await bridge(root, 'bootstrap-fs-and-lock');
    type Ports = Parameters<typeof mod.createOwnerProactiveScheduler>[0];
    const qq = 'qq:private:11',
      wx = 'wechat:private:22';
    const primary: ReturnType<Ports['getSocialV2State']> = { key: qq, ownerAlarmTimers: new Map() };
    const other: ReturnType<Ports['getSocialV2State']> = { key: wx, ownerAlarmTimers: new Map() };
    const calls: string[] = [];
    let wechat = false;
    const h = mod.createOwnerProactiveScheduler({
      rootDir: '',
      cfg: {
        ownerQQ: '11',
        wechat: { ownerWechatId: '22' },
        socialV2: { enabled: true, proactive: { ownerPrivateEnabled: true } },
      },
      socialV2: {
        paused: false,
        conversations: new Map([
          [qq, primary],
          [wx, other],
        ]),
      },
      convKey,
      boundedTimerDelay,
      readConfigObject: () => ({}),
      atomicWriteJson: () => assert.fail('unexpected write'),
      getCurrentMode: () => 'reserved2',
      getDshReady: () => true,
      isOnebotOnline: () => false,
      isWechatOnline: () => wechat,
      isOwnerQqSessionKey: (k) => k === qq,
      isOwnerChatSessionKey: (k) => k === qq || k === wx,
      resolveOwnerWechatUid: () => 22,
      proactiveTargetEnabled: () => true,
      getSocialV2State: (k) => (k === qq ? primary : other),
      saveSocialV2State: () => {},
      ensureWakeableV2: () => {},
      isConversationBusyV2: () => false,
      sendWakePromptV2: async (key, reason) => {
        calls.push(key + ' ' + reason);
      },
    });
    try {
      const { alarm } = h.createOwnerEventAlarmV2(wx, { title: '提醒', tier: 'mid', delayMin: 5 });
      assert.ok(alarm);
      assert.equal(primary.ownerAlarmTimers.size, 1);
      assert.equal(other.ownerAlarmTimers.size, 0);
      assert.equal(primary.ownerProactive, other.ownerProactive);
      const offline = h.fireOwnerEventAlarmNowV2(qq, alarm.id);
      assert.equal(offline.deferred, true);
      assert.equal(alarm.nagCount, 0);
      assert.equal(calls.length, 0);
      wechat = true;
      const sent = h.fireOwnerEventAlarmNowV2(qq, alarm.id);
      assert.equal(sent.targetKey, wx);
      assert.equal(alarm.nagCount, 1);
      assert.equal(h.cancelOwnerEventAlarmV2(wx, alarm.id).ok, true);
      assert.equal(primary.ownerAlarmTimers.size, 0);
      assert.deepEqual(calls, [wx + ' ownerEventAlarm']);
      return [calls, alarm.tier, alarm.repeatMin, h.parseBeijingTargetTime('2028-03-01 07:30')];
    } finally {
      h.clearOwnerAlarmTimers(primary);
      h.clearOwnerAlarmTimers(other);
    }
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('only a reserved voice turn prewarms one complete reply, once per turn', async () => {
  const mod: typeof import('../core/bridge/mux-and-notice-runtime.js') = await bridge(
    runtimeRoot,
    'mux-and-notice-runtime',
  );
  for (const enabled of [false, true]) {
    const { ports, unused, state } = await makeMux(runtimeRoot);
    const calls: string[] = [];
    const h = mod.createMuxAndNoticeRuntime({
      ...ports,
      ROOT: '',
      DSH_CONTROL_TIMEOUT_MS: 1000,
      SILENT_TURN_TIMEOUT_MS: 1000,
      ownerContext: null,
      companionState: null,
      sqliteMemory: null,
      isOwnerChatSessionKey: () => false,
      getCfg: () => ({
        socialV2: {
          smartChime: { groupAutoVoiceProb: 1 },
          voice: { tts: { enabled } },
          fastPath: { streamFirstBubble: false },
        },
      }),
      getState: unused,
      getIsAgyBackend: () => true,
      getSocial: () => ({ silentTurns: new Map(), exitingSessions: new Set() }),
      getSocialV2State: () => ({ ...state, sendTimes: [] }),
      collectors: new Map(),
      v2TurnStartAt: new Map(),
      turnLeaseNoted: new Set(),
      sendToolSucceededSessions: new Set(),
      pendingSendToolCalls: new Map(),
      toolCallNames: new Map(),
      activeWaits: new Map(),
      biliRuntime: { activeTurns: new Map() },
      botPermissions: { evaluate: () => ({ allowed: true }), resetTurnCounters: unused },
      runtimeMetrics: { recordTurnOutcome: unused },
      markTurnStarted: () => {},
      markTurnDelivered: unused,
      refreshMode: unused,
      refreshPresetList: unused,
      reconcileSessionPolicies: unused,
      handleSessionSnapshot: unused,
      recordSessionUsage: () => {},
      isSendToolName: unused,
      sanitizeToolArgs: unused,
      appendToolLog: unused,
      v2ToolEnabled: () => true,
      isSleepingConfigV2: unused,
      preSleepWaitBlockedV2: unused,
      requestedReadThroughSeqV2: unused,
      cancelReplyCheckV2: unused,
      scheduleReplyCheckV2: unused,
      resolveReplyTargetV2: unused,
      sendStickerV2: unused,
      speakVoiceV2: unused,
      prewarmAutoVoiceV2: (_, msg) => {
        calls.push(msg);
      },
      autoVoiceRng: () => 0,
      computeGapsV2: unused,
      sendMessagesV2: unused,
      clearAllPendingWakeLeases: unused,
      sleep: unused,
    });
    const push = (type: string, fullText: string) =>
      h.processMuxEnvelope({
        payload: { type: 'session/event', sessionId: 's', event: { type, data: { turn: 1, fullText } } },
      });
    await push('turn/start', '');
    for (const msg of ['</cat-reply>', '<cat-reply>你好', '<cat-reply>你好||晚上好</cat-reply>'])
      await push('assistant/text_delta', msg);
    assert.deepEqual(calls, []);
    for (let i = 0; i < 2; i++) await push('assistant/text_delta', '<cat-reply>你好</cat-reply>');
    assert.deepEqual(calls, enabled ? ['你好'] : []);
  }
});

test('offline prompts retain metadata and a switched OneBot account cancels queued delivery', async () => {
  const run = async (root: string) => {
    const mod: typeof import('../core/bridge/qq-send-chain-and-prompt-queue.js') = await bridge(
      root,
      'qq-send-chain-and-prompt-queue',
    );
    type Ports = Parameters<typeof mod.createSendChainAndPromptQueue>[0];
    const unused = (): never => {
      throw new Error('unexpected dependency');
    };
    const key = 'qq:group:42';
    const calls: object[][] = [];
    const bot = {
      _connectionEpoch: 1,
      call: unused,
      sendPrivateMessage: unused,
      sendGroupMessage: async (_: number, segments: object[]) => {
        calls.push(segments);
        return { message_id: 5 };
      },
    };
    const queued: Ports['queued'] = new Map();
    const ports: Ports = {
      SEND_TIMEOUT_MS: 500,
      QUEUE_MAX: 2,
      KNOWN_AGENT_TOKENS: new Set(['test-marker']),
      EXTRA_PROTECTED_TOKENS: [],
      cfg: { sendDelayMs: 0 },
      api: { backendMode: 'agy-cli', sessions: { prompt: unused } },
      isAgyBackend: true,
      social: { exitingSessions: new Set() },
      socialV2: { paused: false, conversations: new Map() },
      botPermissions: { evaluate: unused },
      sqliteMemory: { recallAsync: unused, episodes: { recall: unused, track: unused } },
      semanticAux: { embedText: unused },
      promptAudit: { record: unused },
      pendingWakeKeys: new Set(),
      pendingCarryoverReasons: new Map(),
      queued,
      turnNoticeTimes: new Map(),
      promptQueues: new Map(),
      getBot: () => bot,
      getBotForKey: () => bot,
      isWechatKey: () => false,
      getState: () => ({ sessions: { [key]: 'session1' } }),
      getDshReady: () => false,
      getCurrentMode: () => 'reserved2',
      getSelfUserId: () => 10,
      getSelfDisplayName: () => 'test',
      getSelfNickname: () => 'test',
      hasKnownTokenFragment: () => false,
      redactSensitiveText: (s) => s,
      canonicalV2Key: (key) => key,
      allowed: () => true,
      isOwnerQqSessionKey: () => false,
      rememberSelfSentMessageId: () => {},
      markGroupMuted: unused,
      sessionPolicy: () => 'active',
      isSessionAllowedInCurrentMode: () => true,
      readRoleState: () => ({ role: 'test', mode: 'active' }),
      resolveSessionRole: unused,
      isDirectedAtAi: unused,
      saveSocialV2State: unused,
      proactiveTargetEnabled: unused,
      disarmPendingWakeLease: unused,
      ensureSession: unused,
      enqueueForRetry: unused,
      getSocialV2State: unused,
      extractContextQueryV2: unused,
      buildWakePromptV2: unused,
      buildWakeSnapshotV2: unused,
      preCacheWakeSnapshotImages: unused,
      wakeReasonSeq: unused,
      currentRoleHint: unused,
      buildContextBlock: unused,
      withSlangContext: unused,
      resolveMediaList: unused,
      isCurrentSession: unused,
      noteModelMessagesV2: unused,
      auditAndSend: unused,
      roleCardSignature: unused,
      roleInjectStore: unused,
      saveRoleInjectStore: unused,
      roleHintForMode: unused,
      convertExampleSpacesToComma: unused,
      scheduleSocialReplyImpl: unused,
      appendActivity: () => {},
      log: () => {},
    };
    const h = mod.createSendChainAndPromptQueue(ports);
    if (root === runtimeRoot) {
      const lock = Promise.withResolvers<string>();
      const starts: string[] = [];
      const online = mod.createSendChainAndPromptQueue({
        ...ports,
        isAgyBackend: false,
        getDshReady: () => true,
        ensureSession: (k) => {
          starts.push(k);
          return lock.promise;
        },
      });
      const submit = (k: string) => online.deliverPrompt(k, 'test', { silent: true });
      const pending = Array.from({ length: 33 }, () => assert.rejects(submit(key), /reset/));
      await assert.rejects(submit(key), { code: 'PROMPT_QUEUE_FULL' });
      online.drainPromptQueue(key, 'reset');
      const next = online.deliverPrompt(key, 'new', { beforeDispatch: () => false });
      assert.deepEqual(starts, [key]);
      for (let n = 2; n < 512; n++) pending.push(assert.rejects(submit(String(n)), /stop/));
      assert.equal(starts.length, 511);
      await assert.rejects(submit('extra'), { code: 'PROMPT_QUEUE_FULL' });
      const cancelled = assert.rejects(next, /stop/);
      online.drainAllPromptQueues('stop');
      lock.resolve('session1');
      await Promise.all([...pending, cancelled]);
      assert.equal(ports.promptQueues.size, 0);
      assert.deepEqual(await online.deliverPrompt(key, 'after', { beforeDispatch: () => false }),
        { ok: true, skipped: true });
      for (const silent of [true, false]) {
        const session = Promise.withResolvers<string>();
        let retries = 0;
        const online = mod.createSendChainAndPromptQueue({
          ...ports,
          isAgyBackend: false,
          getDshReady: () => true,
          ensureSession: () => session.promise,
          enqueueForRetry: () => { retries++; },
        });
        const turn = online.deliverPrompt(key, 'old turn', { silent });
        online.drainPromptQueue(key, 'cancelled during session creation');
        session.reject(new Error('会话创建期间已重置'));
        await assert.rejects(turn, /cancelled during session creation/);
        assert.equal(retries, 0);
        assert.equal(ports.promptQueues.size, 0);
      }
    }
    for (const id of ['1', '2', '3'])
      await h.deliverPrompt(key, 'p' + id, { eventId: id, userText: 'text ' + id, selfUserId: '10' });
    assert.deepEqual(
      queued.get(key)?.map((item) => item.eventId),
      ['2', '3'],
    );
    const blocked = h.sendToQQ(key, 'discarded', { ai: true });
    bot._connectionEpoch++;
    assert.equal(await blocked, false);
    assert.equal(calls.length, 0);
    assert.equal(await h.sendToQQ(key, 'hello test-marker', { ai: true }), true);
    await h.sendChainFor(key);
    assert.equal(calls.length, 1);
    assert.equal(JSON.stringify(calls).includes('test-marker'), false);
    assert.equal(h.sendChains.size, 0);
    return [calls, queued, mod.wakeSlotPriority(key, 'atMention', false)];
  };
  assert.deepEqual(await run(runtimeRoot), await run('compat'));
});

test('console cache and compression preserve 4.9.10 HTML, validators and static asset refresh', async (t) => {
  const tmp = mkdtempSync(resolve(tmpdir(), 'console-asset-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const asset = resolve(tmp, 'test.css');
  const html = '<h1>控制台</h1>'.repeat(300);
  const modules: (typeof import('../core/bridge/console-server-runtime.js'))[] = await Promise.all(
    ['compat', runtimeRoot].map((root) => bridge(root, 'console-server-runtime')),
  );
  const [oldPayload, newPayload] = await Promise.all(
    modules.map(async (m) => {
      const cache = m.getCachedConsoleIndexPayload(html, 'sidecar');
      assert.equal(cache, m.getCachedConsoleIndexPayload(html, 'sidecar'));
      assert.notEqual(cache, m.getCachedConsoleIndexPayload(html, 'standalone'));
      assert.equal(m.ifNoneMatchHit('"other", ' + cache.etag, cache), true);
      assert.equal(m.ifNoneMatchHit('wrong', cache), false);
      const outputs = [];
      for (const enc of ['', 'br, gzip', 'br;q=0, gzip', 'gzip;q=0, br;q=0']) {
        const req = { headers: { 'accept-encoding': enc } };
        const out = m.selectPrecompressedConsolePayload(req, cache);
        outputs.push(out);
        assert.deepEqual(await m.negotiateGzipPayloadAsync(req, html), m.negotiateGzipPayload(req, html));
      }
      return { cache, outputs };
    }),
  );
  assert.deepEqual(newPayload, oldPayload);
  for (const m of modules) {
    writeFileSync(asset, html);
    const entry = m.readStaticAssetWithGzipCache(asset, { nowMs: 1 });
    assert.ok(entry.gz);
    writeFileSync(asset, 'revision');
    assert.equal(m.readStaticAssetWithGzipCache(asset, { nowMs: 2 }), entry);
    const refreshed = m.readStaticAssetWithGzipCache(asset, { nowMs: 2000 });
    assert.equal(refreshed.gz, null);
    assert.equal(refreshed.raw.toString(), 'revision');
  }
});

test('a returning QQ group restarts proactive checks and records a single unread event', async (t) => {
  const mod: typeof import('../core/bridge/wake-prompt-and-scheduler.js') = await bridge(
    runtimeRoot,
    'wake-prompt-and-scheduler',
  );
  type Ports = Parameters<typeof mod.createWakePromptAndScheduler>[0];
  type Session = ReturnType<Ports['getSocialV2State']>;
  const st: Session = {
    unread: [],
    recentMessages: [],
    wakeConfig: { triggers: {} },
    lastUnreadSeq: 0,
    agentToken: '',
    pendingWakeFirstAt: 0,
    pendingWakeDeadlineAt: 0,
    pendingWakeImmediateDeadlineAt: 0,
    pendingWakeReason: null,
    bootstrapSent: true,
    mutedUntil: 100,
    notInGroup: true,
    preSleepWaitSatisfiedAt: 0,
    preSleepWaitObservedAt: 0,
    preSleepWaitAccumMs: 0,
    wakeTimes: [],
    lastWakeReason: '',
  };
  const key = 'qq:group:7777';
  const unexpected = (): never => {
    throw new Error('unexpected dependency');
  };
  const saves: string[] = [];
  const h = mod.createWakePromptAndScheduler({
    cfg: {
      ownerQQ: '1',
      proactiveGroupIds: ['7777'],
      socialV2: { memoryV2: { enabled: false }, proactive: { enabled: true } },
    },
    socialV2: { paused: false, conversations: new Map([[key, st]]) },
    getSocialV2State: () => st,
    TURN_BUSY_LEASE_MS: 30000,
    MAX_SEEN_MESSAGE_IDS: 64,
    seenMessageIds: new Set(),
    selfRefShownSessions: new Set(),
    hostLookupUsedKeys: new Set(),
    activeTurnReadOnlyLeases: new Map(),
    sqliteMemory: { recordEvent: unexpected, buildPromptInjection: unexpected },
    runtimeDb: { enqueueTask: unexpected },
    sharedMemory: { buildPromptInjection: unexpected },
    refImageStore: { getStudioConfig: unexpected, matchByText: unexpected, getSelfEntry: unexpected },
    companionState: { buildPromptLine: unexpected },
    agyDailySchedule: { getActiveStudioLinkText: unexpected, buildPromptInjection: unexpected },
    groupStyleManager: { buildPromptInjection: unexpected },
    ncmTogether: { getState: unexpected, getSongCard: unexpected },
    extensionManager: { runHook: unexpected },
    ownerProactiveScheduler: { getOwnerProactiveSchedule: unexpected },
    pendingFactCheckByKey: new Map(),
    pendingIdiomByKey: new Map(),
    pendingNcmEventByKey: new Map(),
    getBotForKey: unexpected,
    allowed: () => true,
    isOwnerUser: () => false,
    rememberSeenForwardIds: (_, ids) => ids,
    onOwnerPrivateIncomingV2: unexpected,
    appendSocialV2PokeImpl: unexpected,
    isCliProcessIdentityBound: () => false,
    roleForWake: unexpected,
    formatMemoryV2: unexpected,
    resolveSessionPromptHintsV2: unexpected,
    formatParticipationV2: unexpected,
    v2ToolEnabled: () => false,
    replyTimingV2: unexpected,
    formatInitialPromptV2: unexpected,
    buildTimeSenseLine: unexpected,
    ensureOwnerProactiveState: unexpected,
    wakeReasonSeq: unexpected,
    findV2MessageBySeq: unexpected,
    clearPendingFactCheckCooldown: unexpected,
    armPendingWakeLease: unexpected,
    disarmPendingWakeLease: unexpected,
    deliverPrompt: unexpected,
    activeWaits: new Map(),
    pendingWakeKeys: new Set(),
    wakeConfigUpdatedKeys: new Set(),
    markReadCalledKeys: new Set(),
    wakeConfigMissCount: new Map(),
    messageMediaStore: new Map(),
    promptQueues: new Map(),
    v2TurnStartAt: new Map(),
    collectors: new Map(),
    turnLeaseNoted: new Set(),
    getState: unexpected,
    getCurrentMode: () => 'reserved2',
    getStickerEntries: unexpected,
    canonicalV2Key: (k) => k,
    isOwnerQqSessionKey: () => false,
    getOwnerInteropContext: () => null,
    saveSocialV2State: ({ key }) => saves.push(key),
    extractContextQueryV2: unexpected,
    getVisibleStickerEntries: unexpected,
    rollbackFactCheckAutoCooldown: unexpected,
    isSessionAllowedInCurrentMode: () => true,
    clearAllPendingWakeLeases: unexpected,
    ensureWakeableV2: unexpected,
    scheduleOwnerProactiveV2: unexpected,
    clearOwnerAlarmTimers: unexpected,
    getSelfUserId: () => '1',
    hasAtAllWithoutExplicitSelf: unexpected,
    getSelfNickCandidates: unexpected,
    isDirectedAtAi: unexpected,
    confirmedSlangListV2: unexpected,
    selfIdentityTextV2: unexpected,
    isGroupMutedNow: () => false,
    isOwnerPrivateSessionKey: () => false,
    resolveSessionWakeOverrideV2: () => null,
    resolveSessionRole: unexpected,
    log: () => {},
  });
  t.after(() => h.cancelProactiveCheckV2(key));
  for (let i = 0; i < 2; i++)
    h.appendSocialV2Message(key, '群友', '你好', '你好', false, false, '888', [], '12345', [], 1234);
  assert.equal(st.notInGroup, false);
  assert.equal(st.bootstrapSent, false);
  assert.equal(st.mutedUntil, 0);
  assert.ok(st.proactiveTimer);
  assert.equal(st.unread.length, 1);
  assert.equal(st.recentMessages.length, 1);
  assert.deepEqual(saves, [key]);
  assert.equal(st.unread[0]?.receivedAt, 1234);
  assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(st.unread[0])), 'receivedAt'), false);
});

test('Bilibili digest forwarding preserves 4.9.10 chunk boundaries, sender and video', async () => {
  const opts = {
    summary: '摘要'.repeat(580) + '\n\n' + '第二段',
    selfNickname: '机器人',
    selfUserId: 'qq:1234',
    videoFileArg: 'file:///example.mp4',
  };
  const nodes = await Promise.all(
    ['compat', runtimeRoot].map(async (root) => {
      const m: typeof import('../core/bridge/v2-media-and-voice-actions.js') = await bridge(
        root,
        'v2-media-and-voice-actions',
      );
      return m.buildBiliDigestForwardNodes(opts);
    }),
  );
  assert.deepEqual(nodes[0], nodes[1]);
  assert.equal(nodes[1]?.at(-1)?.data.content[0]?.type, 'video');
  assert.equal(nodes[1]?.[0]?.data.user_id, '1234');
});

test('social V2 custom presets and JSON-encoded bubbles match 4.9.10', async () => {
  const snapshot = async (root: string) => {
    const routes: typeof import('../core/routes/social-v2-route-helpers.js') = await bridge(
      root,
      '../routes/social-v2-route-helpers',
    );
    const wake = { recommendedProbability: 0.317, maxWakePerHour: 17 };
    const customPresets = [{ id: 'migrated_1', socialV2: { wake } }];
    const active = routes.resolveMatchingSocialPreset({ wake, customPresets });
    assert.equal(active, 'custom:migrated_1');
    return {
      active,
      changed: routes.resolveMatchingSocialPreset({
        wake: { ...wake, maxWakePerHour: 18 },
        customPresets,
      }),
      valid: [active, 'custom:../x', 'eco', 'unknown'].map(routes.isValidSocialV2ActivePreset),
      messages: ['["你好","世界"]', '"单条消息"', '[无效 JSON]', ['第一条', '第二条'], null].map(
        routes.parseRouteMessagesList,
      ),
    };
  };
  assert.deepEqual(await snapshot(runtimeRoot), await snapshot('compat'));
});

test('social V2 media reservations distinguish an unsent image from a lost ACK', async () => {
  const snapshot = async (root: string) => {
    const file: typeof import('../core/routes/social-v2-wechat-file.js') = await bridge(
      root,
      '../routes/social-v2-wechat-file',
    );
    const wait: typeof import('../core/routes/social-v2-wait-and-inspect.js') = await bridge(
      root,
      '../routes/social-v2-wait-and-inspect',
    );
    const attempts: object[] = [];
    const ctx = {
      botPermissions: {
        evaluate(input: { action: string; commit: boolean }) {
          attempts.push(input);
          return { allowed: true, reservation: 'test-token' };
        },
      },
    } as unknown as import('../core/routes/social-v2-wechat-file.js').FileContext;
    const reservation = file.reserveGroupImageQuotaSync(ctx, 'group', '123', 'group:123', true);
    const rolled = [false, true].flatMap((qqSendStarted) =>
      [{ code: 'ETIMEDOUT' }, { _notSentOverWs: true }, { message: '图片不存在' }].map((err) =>
        file.shouldRollbackImageQuota(err, { qqSendStarted }),
      ),
    );
    assert.deepEqual(rolled, [true, true, true, false, true, true]);
    return {
      reservation,
      attempts,
      rolled,
      limits: ['client-ls', 'agy-cli', 'other'].map((backend) => wait.limitMcpWait(backend, 180000)),
    };
  };
  assert.deepEqual(await snapshot(runtimeRoot), await snapshot('compat'));
});

test('4.9.10 install metadata, channel switches and commit-pinned update checks remain compatible', async (t) => {
  const dir = mkdtempSync(resolve('.test-updater-meta-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sha = 'a'.repeat(40);
  writeFileSync(resolve(dir, 'package.json'), JSON.stringify({ version: '4.9.10' }));
  writeFileSync(
    resolve(dir, '.install-meta.json'),
    JSON.stringify({
      version: '5.0.0-beta.1',
      channel: 'beta',
      branch: 'beta',
      commitSha: sha,
      repo: 'example/project',
    }),
  );
  const check = async (root: string) => {
    const updater: typeof import('../core/self-updater.js') = await bridge(root, '../self-updater');
    const version = updater.getLocalVersionInfo(dir);
    assert.equal(version.version, '5.0.0-beta.1');
    const inputs = [
      { branch: 'beta' },
      { betaEnabled: false, branch: 'beta/dev' },
      { branch: 'main', betaBranch: 'preview', repo: 'https://github.com/example/project.git' },
    ];
    const versions = ['4.9.10', '4.9.11', '5.0.0-beta.1', '5.0.0'].map((v) =>
      updater.compareVersions(v, version.version),
    );
    const requests: string[] = [];
    const next = 'b'.repeat(40);
    const { checkedAt, ...result } = await updater.checkPluginUpdate({
      codeRoot: dir,
      channel: 'stable',
      fetchImpl: async (input) => {
        requests.push(String(input));
        return Response.json(
          String(input).endsWith('/package.json')
            ? { version: '4.9.10' }
            : { sha: next, commit: { message: 'Release\nDetails' } },
        );
      },
    });
    assert.ok(checkedAt);
    assert.equal(result.hasUpdate, false);
    assert.equal(result.canSwitchToStable, true);
    assert.ok(requests.some((url) => url.includes(next + '/package.json')));
    return {
      version,
      versions,
      requests,
      result,
      targets: inputs.map((input) => updater.resolveUpdaterTarget(input)),
    };
  };
  assert.deepEqual(await check(runtimeRoot), await check('compat'));
});

test('updater locks interoperate across versions and skipExisting preserves local role files', async (t) => {
  const dir = mkdtempSync(resolve('.test-updater-lock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old: typeof import('../core/self-updater.js') = await bridge('compat', '../self-updater');
  const next: typeof old = await bridge(runtimeRoot, '../self-updater');
  const { existsSync, mkdirSync } = await import('node:fs');
  for (const [writer, reader] of [
    [old, next],
    [next, old],
  ] as const) {
    const lock = writer.acquireSelfUpdateLock(dir, { version: '4.9.10' });
    assert.equal(lock, resolve(dir, reader.SELF_UPDATE_LOCK_FILE));
    reader.releaseSelfUpdateLock(dir);
    assert.equal(existsSync(lock), false);
  }
  const src = resolve(dir, 'upstream'),
    dst = resolve(dir, 'installed');
  mkdirSync(src);
  mkdirSync(dst);
  writeFileSync(resolve(src, 'role.md'), 'new template');
  writeFileSync(resolve(src, 'added.md'), 'added');
  writeFileSync(resolve(dst, 'role.md'), 'local edits');
  next.copyTreeSafeSync(src, dst, { skipExisting: true, guardRoot: dst });
  assert.equal(readFileSync(resolve(dst, 'role.md'), 'utf8'), 'local edits');
  assert.equal(readFileSync(resolve(dst, 'added.md'), 'utf8'), 'added');
});

test('update worker keeps a completed command distinct from an idle one when stdout is buffered', async () => {
  const { runCommandAsync }: typeof import('../core/self-updater.js') = await bridge(
    runtimeRoot,
    '../self-updater',
  );
  // Block this reader briefly while the child publishes its last progress event and exits.
  const result = await runCommandAsync(
    process.execPath,
    ['-e', "console.error('starting');setTimeout(()=>console.log('finished'),40)"],
    {
      timeoutMs: 8000,
      idleTimeoutMs: 800,
      onStderr: () => {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 900);
      },
    },
  );
  assert.equal(result.stdout.trim(), 'finished');
  assert.equal(result.status, 0);
  assert.equal(result.timedOut, false);
  assert.equal(result.idleTimedOut, false);
});

test('5.x updater enforces an independent source and version before modifying an installation', async (t) => {
  const updater: typeof import('../core/self-updater.js') = await bridge(runtimeRoot, '../self-updater');
  const root = mkdtempSync(resolve(tmpdir(), 'update-family-'));
  const old = mkdtempSync(resolve(tmpdir(), 'update-old-'));
  t.after(() => {
    for (const dir of [root, old]) rmSync(dir, { recursive: true, force: true });
  });
  const pkg = (version: string) => JSON.stringify({ name: 'agy-hakimipara', version });
  writeFileSync(resolve(root, 'package.json'), pkg('5.0.0-beta.1'));
  writeFileSync(resolve(old, 'package.json'), pkg('4.9.10'));
  let calls = 0;
  const options = {
    codeRoot: root, targetPluginDir: root,
    fetchImpl: async (url: string | URL | Request) => {
      calls++;
      return Response.json(String(url).endsWith('/package.json')
        ? { version: '4.9.10' } : { sha: 'a'.repeat(40), commit: { message: 'test' } });
    },
  };
  await assert.rejects(updater.checkPluginUpdate({ ...options, repo: 'invalid' }), /无效的更新仓库地址/);
  await assert.rejects(updater.performOnlineUpdate({ ...options, repo: 'invalid' }), /无效的更新仓库地址/);
  const repo = 'example/standalone';
  await assert.rejects(updater.performOnlineUpdate({ ...options, repo, targetPluginDir: old }), /目标目录/);
  assert.equal(calls, 0);
  await assert.rejects(updater.performOnlineUpdate({ ...options, repo, sourceTarballDir: old }), /待安装包/);
  assert.equal(calls, 0);
  for (const allowedRepo of ['', 'https://github.com/leisurelake/agy-hakimipara.git', repo]) {
    await assert.rejects(updater.checkPluginUpdate({ ...options, repo: allowedRepo }), /远端版本/);
  }
  assert.ok(calls > 0);
  for (const allowedRepo of ['', 'https://github.com/leisurelake/agy-hakimipara.git', repo]) {
    const status = await updater.checkPluginUpdate({
      ...options, repo: allowedRepo,
      fetchImpl: async (url) => Response.json(String(url).endsWith('/package.json')
        ? { version: '5.0.1' } : { sha: 'b'.repeat(40), commit: { message: 'test' } }),
    });
    assert.equal(status.remote.version, '5.0.1');
  }
  assert.equal(readFileSync(resolve(root, 'package.json'), 'utf8'), pkg('5.0.0-beta.1'));
  assert.equal(readFileSync(resolve(old, 'package.json'), 'utf8'), pkg('4.9.10'));
});
