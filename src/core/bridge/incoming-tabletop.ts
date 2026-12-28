type Id = string | number;
type Incoming = {
  user_id: Id;
  self_id?: Id;
  message_id?: Id;
  msg_id?: Id;
  sender?: { nickname?: string; card?: string };
  message?: string | { type: string; data?: { qq?: Id } }[];
};
type Config = { socialV2?: { trpg?: { personaRoastOnCrit?: boolean }; tabletop?: { aiHost?: boolean } } };
type TabletopInput = {
  text: string;
  sessionKey: string;
  kind: string;
  userId: Id;
  senderName: string;
  mentions: unknown[];
  isOwner: boolean;
  config: unknown;
  aiHostAvailable: boolean;
};
type TabletopResult = {
  handled: boolean;
  targetSessionKey?: string;
  privateReplies?: { userId: Id; text: string; isDealCard?: boolean; seatNo?: number; name?: string }[];
  publicReply?: string;
  aiHostDirective?: string;
};
interface Store {
  isBotListed?(key: string, user: Id): boolean;
  getSheet?(key: string, user: Id): { customName?: string } | undefined;
  logs?: {
    isRecording?(key: string): boolean;
    recordLine(
      key: string,
      entry: { sender: string; userId: Id; text: string; isDice: boolean; isBot: boolean; nowMs: number },
    ): void;
  };
  tabletop?: { handleIncomingMessage(input: TabletopInput): TabletopResult | null };
}
interface Stage {
  trpgStore?: Store;
  sanitizeDisplayName(name?: string): string;
  getBot?(): { setGroupCard?(group: number, user: number, card: string): Promise<unknown> } | null;
  convKey(kind: string, user: Id, channel: string): string;
  sendToQQ(key: string, text: string, opts: { ai: false }): Promise<unknown>;
  recordSentMessagesV2(key: string, messages: string[], opts: { skipTrpgLog: true }): void;
  getSelfDisplayName?(): string;
  appendActivity(text: string): void;
  isGroupMutedNow(key: string): boolean;
  appendSocialV2Message(
    key: string,
    sender: string,
    text: string,
    plain: string,
    quoteSelf: boolean,
    owner: boolean,
    messageId: Id | null,
    media: unknown[],
    user: Id | null,
    forwards: string[],
    received?: number,
    self?: boolean,
    quoted?: Id | null,
    options?: { kind: 'trpg' | 'tabletop'; skipMemeSuspect: true },
  ): void;
  lastSendSucceeded?(key: string): boolean;
  getSocialV2State(key: string): { bootstrapSent: boolean };
  saveSocialV2State(opts: { key: string }): void;
  scheduleWakeV2(key: string, reason: string): void;
}
interface Input {
  buildIncomingMentions(opts: { includeSelf: false }): unknown[];
  event: Incoming;
  selfUserId: Id;
  key: string;
  rewrittenBuiltinSlash?: string;
  plainContent: string;
  kind: string;
  cfg: Config;
  isOwner: boolean;
  incomingChannel: string;
  currentMode: string;
  receivedAt: number;
  socialV2: { paused?: boolean };
  textContent: string;
  quoteTargetIsSelf: boolean;
  mediaList: unknown[];
  quotedMessageId: Id | null;
  flushDeferredExtHistory(): void;
  ticket: { recalled?: boolean };
}
import { handleTrpgCommand } from '../trpg-dice.js';

import { fallbackChannel } from '../runtime-error-telemetry.js';
function noteFailedSend() {
  fallbackChannel.publish('bridge.incoming-tabletop:send');
}
function captureStage({
  trpgStore,
  sanitizeDisplayName,
  getBot,
  convKey,
  sendToQQ,
  recordSentMessagesV2,
  getSelfDisplayName,
  appendActivity,
  isGroupMutedNow,
  appendSocialV2Message,
  lastSendSucceeded,
  getSocialV2State,
  saveSocialV2State,
  scheduleWakeV2,
}: Stage) {
  return {
    trpgStore,
    sanitizeDisplayName,
    getBot,
    convKey,
    sendToQQ,
    recordSentMessagesV2,
    getSelfDisplayName,
    appendActivity,
    isGroupMutedNow,
    appendSocialV2Message,
    lastSendSucceeded,
    getSocialV2State,
    saveSocialV2State,
    scheduleWakeV2,
  };
}
function prepareTurn(
  ports: ReturnType<typeof captureStage>,
  {
    buildIncomingMentions,
    event,
    selfUserId,
    key,
    rewrittenBuiltinSlash,
    plainContent,
    kind,
    cfg,
    isOwner,
    incomingChannel,
    currentMode,
    receivedAt,
    socialV2,
    textContent,
    quoteTargetIsSelf,
    mediaList,
    quotedMessageId,
    flushDeferredExtHistory,
    ticket,
  }: Input,
) {
  const { trpgStore } = ports;
  const extractNonSelfMentions = () => buildIncomingMentions({ includeSelf: false });

  const effSelfIdForBot = String(event?.self_id ?? selfUserId ?? '').trim();
  const explicitAtSelfForBot =
    Boolean(effSelfIdForBot) &&
    Array.isArray(event?.message) &&
    event.message.some((seg) => seg?.type === 'at' && String(seg?.data?.qq ?? '') === effSelfIdForBot);
  const senderIsListedBot = Boolean(event?.user_id && trpgStore?.isBotListed?.(key, event.user_id));

  const effectiveBuiltinText = rewrittenBuiltinSlash || plainContent;

  const canEnterTrpg =
    !senderIsListedBot &&
    effectiveBuiltinText &&
    (effectiveBuiltinText[0] === '.' ||
      effectiveBuiltinText[0] === '。' ||
      (explicitAtSelfForBot && /(?:^|\s)[.。]\S/.test(effectiveBuiltinText)));

  return {
    ...ports,
    buildIncomingMentions,
    event,
    selfUserId,
    key,
    rewrittenBuiltinSlash,
    plainContent,
    kind,
    cfg,
    isOwner,
    incomingChannel,
    currentMode,
    receivedAt,
    socialV2,
    textContent,
    quoteTargetIsSelf,
    mediaList,
    quotedMessageId,
    flushDeferredExtHistory,
    ticket,
    extractNonSelfMentions,
    explicitAtSelfForBot,
    senderIsListedBot,
    effectiveBuiltinText,
    canEnterTrpg,
  };
}
type Turn = ReturnType<typeof prepareTurn>;
type Dice = ReturnType<typeof handleTrpgCommand>;
export function createTabletopStage(deps: Stage) {
  const ports = captureStage(deps);
  return async function runTabletop(input: Input) {
    const turn = prepareTurn(ports, input);
    const {
      canEnterTrpg,
      kind,
      sanitizeDisplayName,
      event,
      extractNonSelfMentions,
      effectiveBuiltinText,
      key,
      trpgStore,
      cfg,
      explicitAtSelfForBot,
      isOwner,
    } = turn;
    if (canEnterTrpg) {
      const trpgSender =
        kind === 'group'
          ? sanitizeDisplayName(event.sender?.card || event.sender?.nickname) || String(event.user_id)
          : sanitizeDisplayName(event.sender?.nickname || event.sender?.card) || String(event.user_id);
      const trpgMentions = extractNonSelfMentions();
      const trpgRes = handleTrpgCommand({
        text: effectiveBuiltinText,
        sessionKey: key,
        userId: event.user_id,
        senderName: trpgSender,
        store: trpgStore as ReturnType<typeof import('../trpg-dice.js').createTrpgStore> | undefined,
        config: cfg.socialV2?.trpg,
        mentions: trpgMentions,
        explicitAtSelf: explicitAtSelfForBot,
        isOwner,
      });
      if (trpgRes.handled) {
        return deliverDice(turn, trpgSender, trpgRes);
      }
    }
    return playTabletop(turn, null);
  };
}
async function deliverDice(turn: Turn, trpgSender: string, trpgRes: Dice) {
  const {
    incomingChannel,
    getBot,
    event,
    convKey,
    key,
    sendToQQ,
    currentMode,
    recordSentMessagesV2,
    trpgStore,
    plainContent,
    receivedAt,
    getSelfDisplayName,
    selfUserId,
    appendActivity,
  } = turn;
  if (trpgRes.groupCardUpdate && incomingChannel === 'qq') {
    const gcu = trpgRes.groupCardUpdate;
    void Promise.resolve(getBot?.()?.setGroupCard?.(Number(gcu.groupId), Number(gcu.userId), gcu.card)).catch(
      () => fallbackChannel.publish('bridge.incoming-tabletop:group-card'),
    );
  }
  if (trpgRes.privateReply && event.user_id) {
    const privTarget = convKey('private', event.user_id, incomingChannel);
    if (privTarget === key) {
      await sendToQQ(key, trpgRes.privateReply, { ai: false }).catch(noteFailedSend);
      if (currentMode === 'reserved2')
        recordSentMessagesV2(key, [trpgRes.privateReply], { skipTrpgLog: true });
    } else {
      if (trpgRes.publicReply) {
        await sendToQQ(key, trpgRes.publicReply, { ai: false }).catch(noteFailedSend);
        if (currentMode === 'reserved2')
          recordSentMessagesV2(key, [trpgRes.publicReply], { skipTrpgLog: true });
      }
      await sendToQQ(privTarget, trpgRes.privateReply, { ai: false }).catch(noteFailedSend);
    }
  } else if (trpgRes.publicReply) {
    await sendToQQ(key, trpgRes.publicReply, { ai: false }).catch(noteFailedSend);
    if (currentMode === 'reserved2') recordSentMessagesV2(key, [trpgRes.publicReply], { skipTrpgLog: true });
  }
  if (trpgStore?.logs?.isRecording?.(key) && !/(?:^|\s)[.。]\s*log(?:\s|$)/i.test(plainContent)) {
    const sheetWho = trpgStore.getSheet?.(key, event.user_id)?.customName || trpgSender;
    trpgStore.logs.recordLine(key, {
      sender: sheetWho,
      userId: event.user_id,
      text: plainContent,
      isDice: true,
      isBot: false,
      nowMs: receivedAt,
    });
    if (trpgRes.publicReply) {
      trpgStore.logs.recordLine(key, {
        sender: (typeof getSelfDisplayName === 'function' && getSelfDisplayName()) || '骰娘',
        userId: selfUserId || 'bot',
        text: trpgRes.publicReply,
        isDice: true,
        isBot: true,
        nowMs: receivedAt + 1,
      });
    }
  }
  appendActivity(`${key} [trpg] ${trpgSender} 执行骰娘指令：${plainContent.slice(0, 60)}`);

  return finishDice(turn, trpgSender, trpgRes);
}
function finishDice(turn: Turn, trpgSender: string, trpgRes: Dice) {
  const {
    currentMode,
    cfg,
    socialV2,
    isGroupMutedNow,
    key,
    appendSocialV2Message,
    textContent,
    plainContent,
    quoteTargetIsSelf,
    isOwner,
    event,
    mediaList,
    receivedAt,
    quotedMessageId,
    flushDeferredExtHistory,
    selfUserId,
  } = turn;
  if (
    currentMode === 'reserved2' &&
    trpgRes.critEvent &&
    cfg.socialV2?.trpg?.personaRoastOnCrit !== false &&
    !socialV2.paused &&
    !isGroupMutedNow(key)
  ) {
    return playTabletop(turn, trpgRes);
  } else {
    if (currentMode === 'reserved2') {
      appendSocialV2Message(
        key,
        trpgSender,
        textContent,
        plainContent,
        quoteTargetIsSelf,
        isOwner,
        event.message_id ?? event.msg_id ?? null,
        mediaList,
        event.user_id ?? null,
        [],
        receivedAt,
        false,
        quotedMessageId,
        { kind: 'trpg', skipMemeSuspect: true },
      );
      flushDeferredExtHistory();
      if (trpgRes.publicReply) {
        appendSocialV2Message(
          key,
          '骰娘',
          trpgRes.publicReply,
          trpgRes.publicReply,
          false,
          false,
          null,
          [],
          selfUserId,
          [],
          0,
          false,
          null,
          { kind: 'trpg', skipMemeSuspect: true },
        );
      }
    }
    return;
  }
}
function playTabletop(turn: Turn, trpgCritEvent: Dice | null) {
  const {
    senderIsListedBot,
    effectiveBuiltinText,
    trpgStore,
    kind,
    sanitizeDisplayName,
    event,
    currentMode,
    cfg,
    socialV2,
    isGroupMutedNow,
    key,
    extractNonSelfMentions,
    isOwner,
  } = turn;
  if (
    !senderIsListedBot &&
    !trpgCritEvent &&
    effectiveBuiltinText &&
    trpgStore?.tabletop?.handleIncomingMessage
  ) {
    const ttSender =
      kind === 'group'
        ? sanitizeDisplayName(event.sender?.card || event.sender?.nickname) || String(event.user_id)
        : sanitizeDisplayName(event.sender?.nickname || event.sender?.card) || String(event.user_id);
    const aiHostAvailable = Boolean(
      currentMode === 'reserved2' &&
      cfg.socialV2?.tabletop?.aiHost !== false &&
      !socialV2.paused &&
      !(kind === 'group' && isGroupMutedNow(key)),
    );
    const ttRes = trpgStore.tabletop.handleIncomingMessage({
      text: effectiveBuiltinText,
      sessionKey: key,
      kind,
      userId: event.user_id,
      senderName: ttSender,
      mentions: extractNonSelfMentions(),
      isOwner,
      config: cfg.socialV2?.tabletop,
      aiHostAvailable,
    });
    if (ttRes?.handled) {
      return deliverTabletop(turn, ttSender, ttRes);
    }
  }
  return continueChat(turn, trpgCritEvent);
}
async function deliverTabletop(turn: Turn, ttSender: string, ttRes: TabletopResult) {
  const {
    key,
    convKey,
    incomingChannel,
    sendToQQ,
    lastSendSucceeded,
    currentMode,
    recordSentMessagesV2,
    appendActivity,
    plainContent,
  } = turn;
  const pubTargetKey = ttRes.targetSessionKey || key;
  const failedDealTargets = [];
  if (Array.isArray(ttRes.privateReplies)) {
    for (const pr of ttRes.privateReplies) {
      if (!pr?.userId || !pr?.text) continue;
      const privKey = convKey('private', pr.userId, incomingChannel);
      let dmDelivered = false;
      try {
        const sentRes = await sendToQQ(privKey, pr.text, { ai: false });
        dmDelivered =
          sentRes !== false &&
          (typeof lastSendSucceeded === 'function' ? Boolean(lastSendSucceeded(privKey)) : true);
      } catch {
        dmDelivered = false;
      }
      if (dmDelivered && currentMode === 'reserved2' && privKey === key) {
        recordSentMessagesV2(key, [pr.text], { skipTrpgLog: true });
      }
      if (!dmDelivered && pr.isDealCard && privKey !== pubTargetKey) {
        failedDealTargets.push(
          pr.seatNo ? `[#${pr.seatNo} ${pr.name || pr.userId}]` : String(pr.name || pr.userId),
        );
      }
    }
  }
  if (ttRes.publicReply) {
    await sendToQQ(pubTargetKey, ttRes.publicReply, { ai: false }).catch(noteFailedSend);
    if (currentMode === 'reserved2') {
      recordSentMessagesV2(pubTargetKey, [ttRes.publicReply], { skipTrpgLog: true });
    }
  }
  if (failedDealTargets.length > 0) {
    const fallbackGuide = `⚠️ 检测到 ${failedDealTargets.join('、')} 私聊通道受限（非好友或临时会话拦截），底词未能主动送达！请直接私戳机器人发送「.查词」0-Token 秒领你的专属底词。`;
    await sendToQQ(pubTargetKey, fallbackGuide, { ai: false }).catch(noteFailedSend);
    if (currentMode === 'reserved2') {
      recordSentMessagesV2(pubTargetKey, [fallbackGuide], { skipTrpgLog: true });
    }
  }
  appendActivity(`${pubTargetKey} [tabletop] ${ttSender}：${plainContent.slice(0, 60)}`);

  recordTabletop(turn, ttSender, ttRes, pubTargetKey);
  return undefined;
}
function recordTabletop(turn: Pick<Turn,
  | 'currentMode' | 'appendSocialV2Message' | 'key' | 'textContent'
  | 'plainContent' | 'quoteTargetIsSelf' | 'isOwner' | 'event'
  | 'mediaList' | 'receivedAt' | 'quotedMessageId' | 'flushDeferredExtHistory'
  | 'getSocialV2State' | 'saveSocialV2State' | 'scheduleWakeV2' | 'selfUserId'
>, ttSender: string, ttRes: TabletopResult, pubTargetKey: string) {
  const {
    currentMode,
    appendSocialV2Message,
    key,
    textContent,
    plainContent,
    quoteTargetIsSelf,
    isOwner,
    event,
    mediaList,
    receivedAt,
    quotedMessageId,
    flushDeferredExtHistory,
    getSocialV2State,
    saveSocialV2State,
    scheduleWakeV2,
    selfUserId,
  } = turn;
  if (currentMode === 'reserved2') {
    appendSocialV2Message(
      key,
      ttSender,
      textContent,
      plainContent,
      quoteTargetIsSelf,
      isOwner,
      event.message_id ?? event.msg_id ?? null,
      mediaList,
      event.user_id ?? null,
      [],
      receivedAt,
      false,
      quotedMessageId,
      { kind: 'tabletop', skipMemeSuspect: true },
    );
    flushDeferredExtHistory();
    if (ttRes.aiHostDirective) {
      const hostNote = `[海龟汤汤主指令] ${ttRes.aiHostDirective}`;
      appendSocialV2Message(key, '系统', hostNote, hostNote, false, false, null, [], null, []);
      const hostSt = getSocialV2State(key);
      hostSt.bootstrapSent = true;
      saveSocialV2State({ key });
      scheduleWakeV2(key, 'tabletop_host');
    } else if (ttRes.publicReply && pubTargetKey === key) {
      appendSocialV2Message(
        key,
        '桌游裁判',
        ttRes.publicReply,
        ttRes.publicReply,
        false,
        false,
        null,
        [],
        selfUserId,
        [],
        0,
        false,
        null,
        { kind: 'tabletop', skipMemeSuspect: true },
      );
    }
  }
  return;
}
function continueChat(turn: Pick<Turn,
  | 'ticket' | 'flushDeferredExtHistory' | 'trpgStore' | 'key'
  | 'plainContent' | 'event' | 'kind' | 'sanitizeDisplayName'
  | 'receivedAt' | 'explicitAtSelfForBot' | 'effectiveBuiltinText'
>, trpgCritEvent: Dice | null) {
  const {
    ticket,
    flushDeferredExtHistory,
    trpgStore,
    key,
    plainContent,
    event,
    kind,
    sanitizeDisplayName,
    receivedAt,
    explicitAtSelfForBot,
    effectiveBuiltinText,
  } = turn;
  if (ticket.recalled) {
    flushDeferredExtHistory();
    return;
  }
  if (!trpgCritEvent && trpgStore?.logs?.isRecording?.(key) && plainContent) {
    const rpSender =
      trpgStore.getSheet?.(key, event.user_id)?.customName ||
      (kind === 'group'
        ? sanitizeDisplayName(event.sender?.card || event.sender?.nickname) || String(event.user_id)
        : sanitizeDisplayName(event.sender?.nickname || event.sender?.card) || '私聊');
    trpgStore.logs.recordLine(key, {
      sender: rpSender,
      userId: event.user_id,
      text: plainContent,
      isDice: false,
      isBot: false,
      nowMs: receivedAt,
    });
  }
  return { explicitAtSelfForBot, effectiveBuiltinText, trpgCritEvent };
}
