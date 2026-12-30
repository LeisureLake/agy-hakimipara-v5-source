import { createMentionFilter } from '../v5/mention-guard.js';
import { releaseWake } from '../v5/wake-ownership.js';
type Id = string | number;
type Role = { role: string | null; mode: string };
type SessionStore = { delete(key: string): unknown };
import { fallbackChannel } from '../runtime-error-telemetry.js';
import type { Pending } from './mux-pending-and-notices.js';
type Config = {
  ownerQQ?: Id;
  ackMessage?: string;
  social?: {
    activeReplyDelayMinMs?: number;
    activeReplyDelayMaxMs?: number;
    triggerProbability?: number;
  };
};
type AdminInput = {
  key: string;
  kind: string;
  id: Id;
  incomingChannel: string;
  plainContent: string;
  isOwner: boolean;
  roleState: Role;
  cfg: Config;
};
type Event = {
  user_id: Id;
  self_id?: Id;
  sender?: { card?: string; nickname?: string; user_id?: Id };
  message?: unknown;
};
type Poke = Partial<Event> & {
  sub_type?: string;
  group_id?: Id;
  groupId?: Id;
  sender_id?: Id;
  target_id?: Id;
  targetId?: Id;
  _channel?: string;
  action?: string;
  suffix?: string;
};
type LegacyInput = {
  quotedMessageId?: Id | null;
  key: string;
  kind: string;
  event: Event;
  cfg: Config;
  textContent: string;
  plainContent: string;
  mediaList: unknown[];
  messageRef: string;
  quoteTargetIsSelf: boolean;
  isOwner: boolean;
};
type Delivery = { eventId?: string; userText?: string; selfUserId?: string; media?: unknown[] };
type State = { phase: string; lastActiveMessageAt: number; probeDeadline: number };
interface Dependencies {
  rejectPoke?: ReturnType<typeof createPokeFilter>;
  ROOT: string;
  DSH_CONTROL_TIMEOUT_MS: number;
  SILENT_MARKER: string;
  DIRECTION_HINT: string;
  SPACE_SPLIT_HINT: string;
  getState(): {
    sessions: Record<string, string>;
    sessionSlots?: Record<string, unknown>;
    sessionPolicies: Record<string, unknown>;
  };
  getApi(): {
    stopSessionWork(id: string): Promise<unknown>;
    workspace: { archiveSession(opts: { sessionId: string }): Promise<unknown> };
  };
  getSocial(): Record<'silentTurns' | 'exitingSessions' | 'recentMessages' | 'pendingSummaries' | 'states' | 'silentContext', SessionStore>;
  getSocialV2(): { conversations: SessionStore; paused: boolean };
  getCurrentMode(): string;
  getSelfUserId(): Id;
  getDshReady(): boolean;
  bumpSessionEpoch(): void;
  modelAppliedSessions: SessionStore;
  reverse: SessionStore;
  forgetDeliveryCursor(id: string): void;
  collectors: SessionStore;
  sendToolSucceededSessions: SessionStore;
  pendingSendToolCalls: SessionStore;
  v2TurnStartAt: SessionStore;
  turnLeaseNoted: SessionStore;
  toolCallNames: SessionStore;
  pending: Map<string, Pending>;
  cancelPendingEntry(entry: Pending): Promise<unknown>;
  queued: SessionStore;
  queuedHintAt: SessionStore;
  sessionPromises: SessionStore;
  drainPromptQueue(key: string, reason: string): void;
  messageMediaStore: SessionStore;
  slangWindows: SessionStore;
  slangExtractionCooldowns: SessionStore;
  slangSubmitTimes: SessionStore;
  cancelSocialTimers(key: string): void;
  clearSocialV2Timers(key: string): void;
  disarmPendingWakeLease(key: string): void;
  selfRefShownSessions: SessionStore;
  pendingWakeKeys: SessionStore;
  wakeConfigUpdatedKeys: SessionStore;
  markReadCalledKeys: SessionStore;
  wakeConfigMissCount: SessionStore;
  forgetAgentToken(key: string): void;
  ownerContext?: { resetSession?(key: string): void; isTargetKey?(key: string): boolean } | null;
  seenForwardIds: SessionStore;
  sessionRegistry?: {
    cleanupSession?(input: { key: string; sessionId: string; preserveTransport: true }): void;
    sweepBoundedStores?(): void;
  } | null;
  saveSocialV2State(opts?: { key: string }): void;
  saveState(): void;
  withTimeout<T>(action: Promise<T>, timeout: number, label: string): Promise<T>;
  sendToQQ(key: string, msg: string): Promise<unknown>;
  readRoleState(): Role;
  writeRoleState(name: string | null, mode: string): void;
  resolveSessionRole(key: string): string | null;
  sanitizeRoleName(raw: string): string;
  allowed(kind: string, id: Id, cfg: Config, channel: string): boolean;
  agyDailySchedule: {
    setSessionEnabled: ((key: string, enabled: boolean) => void) & { async?: (key: string, enabled: boolean) => Promise<unknown> };
    isSessionEnabled(key: string): boolean;
    getCurrentSlot(): { current?: { start: string; end: string; activity: string } };
  };
  handleAdminModelCommand?: ((cmd: string) => Promise<string | null>) | null;
  feedSlangWindow(key: string, sender: string, content: string): void;
  sanitizeDisplayName(raw?: string): string;
  currentRoleHint(key: string): string;
  sanitizeUntrustedText(raw: string): string;
  mediaHintFor(key: string, ref: string, media: unknown[]): string;
  appendActivity(text: string): void;
  isGroupMutedNow(key: string): boolean;
  hasAtAllWithoutExplicitSelf(message: unknown, self: Id): boolean;
  isSocialEnabled(): boolean;
  appendRecentMessage(key: string, sender: string, text: string, plain: string, quote: boolean, owner: boolean, media: unknown[], ref: string): void;
  socialState(key: string): State;
  appendSummary(key: string, sender: string, text: string, plain: string, owner: boolean, media: unknown[], ref: string): void;
  triggerActiveDurationExit(key: string, state: State, now: number): boolean;
  scheduleSocialReply(
    key: string,
    prompt: string,
    min: number,
    max: number,
    label: string,
    farewell: boolean,
    media: unknown[],
    opts: Delivery,
  ): void;
  isDirectAddress(text: string, event: Event, kind: string, key: string): boolean;
  enterActive(key: string): void;
  buildContextBlock(key: string): string;
  deliverPrompt(
    key: string,
    prompt: string,
    opts: Delivery,
  ): Promise<{ queued?: boolean; retried?: boolean; ok?: boolean; command?: boolean } | null>;
  sendQueueHintOnce(key: string): Promise<unknown>;
  ignoredSender(sender: string, cfg: Config): boolean;
  convKey(kind: string, id: string, channel: string): string;
  modeAllowed(key: string, kind: string, id: string, cfg: Config, mode: string, channel: string): boolean;
  resolveGroupMemberName(group: number, sender: string, channel: string): Promise<string | null>;
  isOwnerUser?: ((user: string, channel: string) => boolean) | null;
  appendSocialV2Poke(
    key: string,
    input: {
      sender: string;
      userId: string | null;
      targetId: string | null;
      targetIsSelf: boolean;
      isOwner: boolean;
      groupId: string | null;
      action: string | undefined;
      suffix: string | undefined;
    },
  ): { text: string };
  isPokeBlockedByOverride?(key: string): boolean;
  getSocialV2State(key: string): Parameters<typeof recordCatchReplyParticipant>[0] & {
    bootstrapSent: boolean;
    wakeConfig?: { triggers?: { poke?: boolean } };
  };
  scheduleWakeV2(key: string, reason: string): void;
  log(line: string): void;
}
/**
 * 内置管理员斜杠指令、非二代传统模式路由与戳一戳通知处理 (src/bridge/admin-legacy-and-poke.js)
 *
 * 从 src/bridge/incoming-command-and-chat-handler.js 解耦出的独立子处理器：
 * - isBuiltinAdminSlashCommand / handleAdminSlashCommand：/reset /new /status /role /silent /active /life /model；
 * - routeNonV2IncomingMessage：传统直通模式与一代社交状态机投递；
 * - handlePokeNoticeImpl：群聊/私聊拍一拍上下文记录与目标仅限自身的唤醒保护 (#262)。
 */
import { pickInbound } from './incoming-preprocess.js';
import fs from 'node:fs';
import path from 'node:path';
import { recordCatchReplyParticipant } from './wake-scheduler-runtime.js';

export function isBuiltinAdminSlashCommand(text: unknown) {
  const cmd = String(text || '');
  return (
    cmd === '/reset' ||
    cmd === '/new' ||
    cmd === '/status' ||
    cmd === '/role' ||
    cmd.startsWith('/role ') ||
    cmd === '/silent' ||
    cmd === '/quiet' ||
    cmd === '/active' ||
    cmd === '/speak' ||
    cmd === '/life' ||
    cmd === '/life on' ||
    cmd === '/life off' ||
    /^\/model(?:\s|$)/i.test(cmd)
  );
}


type Services = Dependencies;
type HandlerGroups = {
  commands: Pick<
    Dependencies,
    | 'log'
    | 'getState'
    | 'getApi'
    | 'getSocial'
    | 'getSocialV2'
    | 'readRoleState'
    | 'resolveSessionRole'
    | 'sendToQQ'
    | 'allowed'
    | 'sanitizeRoleName'
    | 'writeRoleState'
    | 'ROOT'
    | 'agyDailySchedule'
    | 'handleAdminModelCommand'
  >;
  activeSession: Pick<
    Dependencies,
    | 'bumpSessionEpoch'
    | 'modelAppliedSessions'
    | 'reverse'
    | 'forgetDeliveryCursor'
    | 'collectors'
    | 'sendToolSucceededSessions'
    | 'pendingSendToolCalls'
    | 'v2TurnStartAt'
    | 'turnLeaseNoted'
    | 'toolCallNames'
    | 'pending'
    | 'cancelPendingEntry'
    | 'queued'
    | 'queuedHintAt'
    | 'sessionPromises'
    | 'drainPromptQueue'
  >;
  conversation: Pick<
    Dependencies,
    | 'messageMediaStore'
    | 'slangWindows'
    | 'slangExtractionCooldowns'
    | 'slangSubmitTimes'
    | 'cancelSocialTimers'
    | 'clearSocialV2Timers'
    | 'disarmPendingWakeLease'
    | 'selfRefShownSessions'
    | 'pendingWakeKeys'
    | 'wakeConfigUpdatedKeys'
    | 'markReadCalledKeys'
    | 'wakeConfigMissCount'
    | 'forgetAgentToken'
    | 'ownerContext'
    | 'seenForwardIds'
    | 'sessionRegistry'
    | 'saveSocialV2State'
    | 'saveState'
  >;
  shutdown: Pick<Dependencies, 'withTimeout' | 'DSH_CONTROL_TIMEOUT_MS' | 'log' | 'sendToQQ'>;
  legacy: Pick<
    Dependencies,
    | 'ownerContext'
    | 'isGroupMutedNow'
    | 'log'
    | 'getCurrentMode'
    | 'getSelfUserId'
    | 'hasAtAllWithoutExplicitSelf'
    | 'SILENT_MARKER'
    | 'DIRECTION_HINT'
    | 'SPACE_SPLIT_HINT'
    | 'getDshReady'
    | 'sendToQQ'
    | 'feedSlangWindow'
    | 'sanitizeDisplayName'
    | 'currentRoleHint'
    | 'sanitizeUntrustedText'
    | 'mediaHintFor'
    | 'appendActivity'
    | 'isSocialEnabled'
    | 'appendRecentMessage'
    | 'socialState'
    | 'appendSummary'
    | 'triggerActiveDurationExit'
    | 'scheduleSocialReply'
    | 'isDirectAddress'
    | 'enterActive'
    | 'buildContextBlock'
    | 'deliverPrompt'
    | 'sendQueueHintOnce'
  >;
  poke: Pick<
    Dependencies,
    | 'rejectPoke'
    | 'getSocialV2State'
    | 'isOwnerUser'
    | 'getCurrentMode'
    | 'saveSocialV2State'
    | 'getSocialV2'
    | 'appendActivity'
    | 'ignoredSender'
    | 'convKey'
    | 'modeAllowed'
    | 'resolveGroupMemberName'
    | 'appendSocialV2Poke'
    | 'isPokeBlockedByOverride'
    | 'scheduleWakeV2'
  >;
};
type ResetServices = Pick<HandlerGroups, 'activeSession' | 'conversation' | 'shutdown'>;

async function resetSession(
  input: ResetServices,
  key: AdminInput['key'],
  state: ReturnType<Services['getState']>,
  api: ReturnType<Services['getApi']>,
  social: ReturnType<Services['getSocial']>,
  socialV2: ReturnType<Services['getSocialV2']>,
) {
  const {
    activeSession: {
      bumpSessionEpoch,
      modelAppliedSessions,
      reverse,
      forgetDeliveryCursor,
      collectors,
      sendToolSucceededSessions,
      pendingSendToolCalls,
      v2TurnStartAt,
      turnLeaseNoted,
      toolCallNames,
      pending,
      cancelPendingEntry,
      queued,
      queuedHintAt,
      sessionPromises,
      drainPromptQueue,
    },
    conversation: {
      messageMediaStore,
      slangWindows,
      slangExtractionCooldowns,
      slangSubmitTimes,
      cancelSocialTimers,
      clearSocialV2Timers,
      disarmPendingWakeLease,
      selfRefShownSessions,
      pendingWakeKeys,
      wakeConfigUpdatedKeys,
      markReadCalledKeys,
      wakeConfigMissCount,
      forgetAgentToken,
      ownerContext,
      seenForwardIds,
      sessionRegistry,
      saveSocialV2State,
      saveState,
    },
    shutdown: { withTimeout, DSH_CONTROL_TIMEOUT_MS, log, sendToQQ },
  } = input;
  const old = state.sessions[key];
  if (old) {
    bumpSessionEpoch();
    delete state.sessions[key];
    if (state.sessionSlots && Object.hasOwn(state.sessionSlots, key)) delete state.sessionSlots[key];
    modelAppliedSessions.delete(old);
    delete state.sessionPolicies[key];
    reverse.delete(old);
    forgetDeliveryCursor(old);
    collectors.delete(old);
    sendToolSucceededSessions.delete(old);
    pendingSendToolCalls.delete(old);
    v2TurnStartAt.delete(old);
    turnLeaseNoted.delete(old);
    toolCallNames.delete(old);
    social.silentTurns.delete(old);
    social.exitingSessions.delete(old);
    const pe = pending.get(key);
    if (pe) {
      clearTimeout(pe.timer);
      cancelPendingEntry(pe).catch((cause) =>
        fallbackChannel.publish('bridge.admin-legacy-and-poke:fallback:resetSession.cancelPendingEntry', cause),
      );
    }
    pending.delete(key);
    queued.delete(key);
    queuedHintAt.delete(key);
    sessionPromises.delete(key);
    drainPromptQueue(key, '会话已重置');
    social.recentMessages.delete(key);
    messageMediaStore.delete(key);
    social.pendingSummaries.delete(key);
    social.states.delete(key);
    social.silentContext.delete(key);
    slangWindows.delete(key);
    slangExtractionCooldowns.delete(key);
    slangSubmitTimes.delete(key);
    cancelSocialTimers(key);
    clearSocialV2Timers(key);
    releaseWake(pendingWakeKeys, key, disarmPendingWakeLease);
    selfRefShownSessions.delete(key);
    wakeConfigUpdatedKeys.delete(key);
    markReadCalledKeys.delete(key);
    wakeConfigMissCount.delete(key);
    forgetAgentToken(key);
    ownerContext?.resetSession?.(key);
    socialV2.conversations.delete(key);
    seenForwardIds.delete(key);
    sessionRegistry?.cleanupSession?.({ key, sessionId: old, preserveTransport: true });
    sessionRegistry?.sweepBoundedStores?.();
    saveSocialV2State();
    saveState();
    try {
      await withTimeout(api.stopSessionWork(old), DSH_CONTROL_TIMEOUT_MS, 'stopSessionWork');
    } catch (error) {
      log(
        `⚠️ 停止旧会话失败 ${key}：${(error as { message?: unknown } | null)?.message ?? error}；请在推理引擎检查旧任务`,
      );
    }
    try {
      await withTimeout(api.workspace.archiveSession({ sessionId: old }), DSH_CONTROL_TIMEOUT_MS, 'archiveSession');
    } catch (cause) {
      fallbackChannel.publish('bridge.admin-legacy-and-poke:fallback:handleAdminSlashCommand.withTimeout', cause);
    }
    await sendToQQ(key, '已重置会话，下次消息将开新上下文');
  }
  return true;
}

function createAdminHandler(input: HandlerGroups['commands'], reset: ResetServices) {
  const {
    log,
    getState,
    getApi,
    getSocial,
    getSocialV2,
    readRoleState,
    resolveSessionRole,
    sendToQQ,
    allowed,
    sanitizeRoleName,
    writeRoleState,
    ROOT,
    agyDailySchedule,
    handleAdminModelCommand,
  } = input;
  async function handleAdminSlashCommand({ key, kind, id, incomingChannel, plainContent, isOwner, roleState, cfg }: AdminInput) {
    if (!plainContent.startsWith('/')) return false;
    if (!isOwner) {
      if (isBuiltinAdminSlashCommand(plainContent)) {
        log(`忽略非管理员斜杠命令 ${key}`);
        return true;
      }
      return false;
    }
    const state = getState();
    const api = getApi();
    const social = getSocial();
    const socialV2 = getSocialV2();
    if (plainContent === '/reset' || plainContent === '/new') {
      return resetSession(reset, key, state, api, social, socialV2);
    }
    if (plainContent === '/status') {
      const rs = readRoleState();
      const effRole = resolveSessionRole(key);
      await sendToQQ(
        key,
        `会话 ${state.sessions[key] ?? '未创建'}；白名单 ${allowed(kind, id, cfg, incomingChannel) ? '通过' : '拦截'}；角色 ${effRole ?? '无'}；模式 ${rs.mode}`,
      );
      return true;
    }
    if (plainContent === '/role' || plainContent.startsWith('/role ')) {
      const name = sanitizeRoleName(plainContent.slice(5).trim());
      if (!name || name === 'off' || name === 'clear') {
        writeRoleState(null, roleState.mode);
        await sendToQQ(key, '已清除角色，恢复正常人格。');
      } else {
        const roleFile = path.join(ROOT, 'roles', name + '.md');
        if (!await roleAvailable(roleFile)) {
          await sendToQQ(key, `角色「${name}」不存在。请将角色文件放入数据目录 roles/ 下。`);
        } else {
          writeRoleState(name, roleState.mode);
          await sendToQQ(key, `已切换角色：${name}。`);
        }
      }
      return true;
    }
    if (plainContent === '/silent' || plainContent === '/quiet') {
      writeRoleState(roleState.role, 'silent');
      await sendToQQ(key, '已进入静默模式：群友消息不再回复，仅管理员可对话。');
      return true;
    }
    if (plainContent === '/active' || plainContent === '/speak') {
      writeRoleState(roleState.role, 'active');
      await sendToQQ(key, '已退出静默模式，恢复正常回复。');
      return true;
    }
    if (plainContent === '/life' || plainContent === '/life on' || plainContent === '/life off') {
      if (plainContent !== '/life') {
        const enable = plainContent === '/life on';
        try {
          const set = agyDailySchedule.setSessionEnabled;
          if (set.async) await set.async(key, enable);
          else agyDailySchedule.setSessionEnabled(key, enable);
        } catch (cause) {
          fallbackChannel.publish('bridge:daily-schedule-switch-failed', cause);
          await sendToQQ(key, '日程开关未保存，请检查原文件和写入权限后重试。');
          return true;
        }
        await sendToQQ(key, enable
          ? '✅ 已在本会话开启「AGY 每日日程」生活注入'
          : '⏸ 已在本会话关闭「AGY 每日日程」注入（其他会话不受影响）');
      } else {
        const on = agyDailySchedule.isSessionEnabled(key);
        const snap = agyDailySchedule.getCurrentSlot();
        const curTxt = snap.current ? `${snap.current.start}-${snap.current.end} ${snap.current.activity}` : '暂无';
        await sendToQQ(key, `📅 本会话 AGY 每日日程：${on ? '已开启' : '已关闭'}\n当前安排：${curTxt}\n可用 /life on 或 /life off 切换`);
      }
      return true;
    }
    if (/^\/model(?:\s|$)/i.test(plainContent) && typeof handleAdminModelCommand === 'function') {
      try {
        const reply = await handleAdminModelCommand(plainContent);
        if (reply) await sendToQQ(key, reply);
      } catch (error) {
        await sendToQQ(key, `模型指令执行失败：${(error as { message?: unknown } | null)?.message ?? error}`);
      }
      return true;
    }
    return false;
  }
  return handleAdminSlashCommand;
}
function previewLegacyMessage(
  input: Pick<Services,
  | 'getCurrentMode' | 'feedSlangWindow' | 'sanitizeDisplayName' | 'ownerContext'
  | 'currentRoleHint' | 'sanitizeUntrustedText' | 'mediaHintFor' | 'appendActivity'
>,
  { key, kind, event, cfg, textContent, plainContent, mediaList, messageRef, quoteTargetIsSelf, isOwner }: LegacyInput,
) {
  const { getCurrentMode, feedSlangWindow, sanitizeDisplayName, ownerContext, currentRoleHint, sanitizeUntrustedText, mediaHintFor, appendActivity } =
    input;
  const currentMode = getCurrentMode();
  if (kind === 'group') {
    feedSlangWindow(key, sanitizeDisplayName(event.sender?.card || event.sender?.nickname) || String(event.user_id), plainContent);
  }

  const useProvider = Boolean(ownerContext?.isTargetKey?.(key));
  const roleHint = useProvider ? '' : currentRoleHint(key);
  const providerDeliverMeta = useProvider
    ? {
        eventId: messageRef || '',
        userText: plainContent || textContent || '',
        selfUserId: event?.self_id != null ? String(event.self_id) : '',
      }
    : {};
  const modelContent = currentMode === 'closed-agent' && isOwner ? textContent : sanitizeUntrustedText(textContent);
  const senderDisplay = sanitizeDisplayName(event.sender?.card || event.sender?.nickname) || String(event.user_id);
  const promptText =
    (roleHint ? roleHint + '\n\n' : '') +
    (isOwner ? '【管理员】' : '') +
    (kind === 'group' ? `${sanitizeUntrustedText(senderDisplay)}：${modelContent}` : modelContent) +
    mediaHintFor(key, messageRef, mediaList);

  appendActivity(
    `${key} ${isOwner ? '管理员' : '群友'} ${sanitizeDisplayName(event.sender?.nickname) || event.user_id}：${textContent.slice(0, 80)}`,
  );

  return {
    key,
    kind,
    event,
    cfg,
    textContent,
    plainContent,
    mediaList,
    messageRef,
    quoteTargetIsSelf,
    isOwner,
    currentMode,
    roleHint,
    providerDeliverMeta,
    senderDisplay,
    promptText,
  };
}
function createLegacyHandler(input: Pick<Services,
  | 'isGroupMutedNow' | 'log' | 'hasAtAllWithoutExplicitSelf' | 'getSelfUserId' | 'isSocialEnabled'
  | 'appendRecentMessage' | 'socialState' | 'appendSummary' | 'triggerActiveDurationExit' | 'mediaHintFor'
  | 'scheduleSocialReply' | 'isDirectAddress' | 'enterActive' | 'sanitizeUntrustedText' | 'DIRECTION_HINT'
  | 'SPACE_SPLIT_HINT' | 'SILENT_MARKER' | 'buildContextBlock' | 'deliverPrompt' | 'getDshReady'
  | 'sendQueueHintOnce' | 'sendToQQ' | 'sanitizeDisplayName' | 'appendActivity' | 'ownerContext'
  | 'getCurrentMode' | 'currentRoleHint' | 'feedSlangWindow'
>) {
  const {
    isGroupMutedNow,
    log,
    hasAtAllWithoutExplicitSelf,
    getSelfUserId,
    isSocialEnabled,
    appendRecentMessage,
    socialState,
    appendSummary,
    triggerActiveDurationExit,
    mediaHintFor,
    scheduleSocialReply,
    isDirectAddress,
    enterActive,
    sanitizeUntrustedText,
    DIRECTION_HINT,
    SPACE_SPLIT_HINT,
    SILENT_MARKER,
    buildContextBlock,
    deliverPrompt,
    getDshReady,
    sendQueueHintOnce,
    sendToQQ,
  } = input;
  async function routeNonV2IncomingMessage(args: LegacyInput) {
    const {
      key,
      kind,
      event,
      cfg,
      textContent,
      plainContent,
      mediaList,
      messageRef,
      quoteTargetIsSelf,
      isOwner,
      currentMode,
      roleHint,
      providerDeliverMeta,
      senderDisplay,
      promptText,
    } = previewLegacyMessage(input, args);
    if (kind === 'group') {
      if (isGroupMutedNow(key)) {
        log(`[mute-guard] ${key} 处于禁言退避期，跳过非二代模式投递`);
        return;
      }
      if (hasAtAllWithoutExplicitSelf(event?.message, event?.self_id ?? getSelfUserId())) {
        log(`[guard] ${key} 忽略 @全体成员 群公告`);
        return;
      }
    }

    if (isSocialEnabled()) {
      const sender = kind === 'group' ? senderDisplay : '私聊';
      appendRecentMessage(key, sender, textContent, plainContent, quoteTargetIsSelf, isOwner, mediaList, messageRef);
      const st = socialState(key);

      const exitReason = st.phase === 'exiting' ? '退场中'
        : st.phase === 'active' && triggerActiveDurationExit(key, st, Date.now()) ? '活跃超时退场中' : '';
      if (exitReason) {
        appendSummary(key, sender, textContent, plainContent, isOwner, mediaList, messageRef);
        log(`社交模式：${key} ${exitReason}，新消息转入摘要`);
        return;
      }

      if (st.phase === 'active' || st.phase === 'probing') {
        st.phase = 'active';
        st.lastActiveMessageAt = Date.now();
        st.probeDeadline = 0;
        if (kind === 'private') {
          const privPrompt = `${roleHint ? roleHint + '\n\n' : ''}${isOwner ? '【管理员】' : ''}${textContent}${mediaHintFor(key, messageRef, mediaList)}`;
          scheduleSocialReply(
            key,
            privPrompt,
            Number(cfg.social?.activeReplyDelayMinMs ?? 2000),
            Number(cfg.social?.activeReplyDelayMaxMs ?? 8000),
            '私聊即时回应',
            false,
            mediaList,
            providerDeliverMeta,
          );
          log(`社交模式：${key} 私聊活跃中收到消息，即时投递`);
          return;
        }
        log(`社交模式：${key} 活跃中收到消息，等待批量检测`);
        return;
      }

      const direct = isDirectAddress(plainContent, event, kind, key) || quoteTargetIsSelf;
      const randomTrigger = Math.random() < Number(cfg.social?.triggerProbability ?? 0.15);
      if (!direct && !randomTrigger) {
        appendSummary(key, sender, textContent, plainContent, isOwner, mediaList, messageRef);
        log(`社交模式：观望中未触发 ${key}（${sender}：${plainContent.slice(0, 40)}）`);
        return;
      }

      enterActive(key);
      const currentLine =
        isOwner && kind === 'private'
          ? `【管理员】${sanitizeUntrustedText(sender)}：${sanitizeUntrustedText(textContent)}`
          : `${sanitizeUntrustedText(sender)}：${sanitizeUntrustedText(textContent)}`;
      const directionHint = textContent.includes('[引用') ? DIRECTION_HINT + '\n' : '';
      const replyInstruction = direct
        ? `请回复消息。\n${directionHint}${SPACE_SPLIT_HINT}`
        : `请根据情况决定是否回复。如果不需要回应、想潜水/不接话，请只输出 ${SILENT_MARKER}；否则正常回复。\n${directionHint}${SPACE_SPLIT_HINT}`;
      const activePrompt = `${roleHint ? roleHint + '\n\n' : ''}【群聊上下文】\n${buildContextBlock(key)}\n【当前消息】${currentLine}${mediaHintFor(key, messageRef, mediaList)}\n\n${replyInstruction}`;
      if (isOwner && kind === 'private') {
        log(`社交模式：管理员私聊触发，立即投递 ${key}`);
        await deliverPrompt(key, activePrompt, { media: mediaList, ...providerDeliverMeta });
      } else {
        scheduleSocialReply(
          key,
          activePrompt,
          Number(cfg.social?.activeReplyDelayMinMs ?? 2000),
          Number(cfg.social?.activeReplyDelayMaxMs ?? 8000),
          '触发进入活跃',
          false,
          mediaList,
          providerDeliverMeta,
        );
      }
      return;
    }

    if (!getDshReady()) await sendQueueHintOnce(key);
    const result = await deliverPrompt(key, promptText, { media: mediaList, ...providerDeliverMeta });
    if (result?.queued) {
      await sendQueueHintOnce(key);
      log(`推理引擎不可用，消息入队 (${key})`);
      return;
    }
    if (result?.retried) return;
    if (result?.ok && !result.command && cfg.ackMessage && currentMode !== 'reserved2') {
      await sendToQQ(key, cfg.ackMessage);
    }
    if (result?.ok) log(`已投递 ${key}: ${promptText.slice(0, 80)}${promptText.length > 80 ? '…' : ''}`);
  }
  return routeNonV2IncomingMessage;
}
export function createPokeFilter(...ports: Parameters<typeof createMentionFilter>) {
  const reject = createMentionFilter(...ports);
  return (key: string, event: Poke, userId: string, groupId: string, owner: boolean) => {
    if (event._channel && event._channel !== 'qq') return false;
    const mention = { self_id: event.self_id, group_id: groupId, user_id: userId, sender: event.sender,
      message: [{ type: 'at', data: { qq: event.self_id } }] };
    return reject(key, mention, owner, Date.now(), null);
  };
}

function createPokeHandler(input: Pick<Services,
  | 'rejectPoke'
  | 'ignoredSender' | 'convKey' | 'getCurrentMode' | 'modeAllowed'
  | 'appendActivity' | 'resolveGroupMemberName' | 'isOwnerUser' | 'appendSocialV2Poke'
  | 'getSocialV2' | 'isPokeBlockedByOverride' | 'getSocialV2State' | 'saveSocialV2State'
  | 'scheduleWakeV2'
>) {
  const {
    ignoredSender,
    convKey,
    getCurrentMode,
    modeAllowed,
    appendActivity,
    resolveGroupMemberName,
    isOwnerUser,
    appendSocialV2Poke,
    getSocialV2,
    isPokeBlockedByOverride,
    getSocialV2State,
    saveSocialV2State,
    scheduleWakeV2,
  } = input;
  function pokeParticipants(event: Poke) {
    return {
      groupId: event.group_id ?? event.groupId ?? null,
      senderId: String(event.sender_id ?? event.user_id ?? event.sender?.user_id ?? ''),
      targetId: String(event.target_id ?? event.targetId ?? ''),
    };
  }
  function isPokeOwner(senderId: string, channel: 'wechat' | 'qq', cfg: Config) {
    if (typeof isOwnerUser === 'function') return Boolean(isOwnerUser(senderId, channel));
    const owner = String(cfg.ownerQQ ?? '').trim();
    return channel === 'qq' && !!owner && senderId === owner;
  }
  async function handlePokeNoticeImpl(event: Poke, cfg: Config) {
    if (!event || event.sub_type !== 'poke') return;
    const selfId = event.self_id;
    const { groupId, senderId, targetId } = pokeParticipants(event);
    if (ignoredSender(senderId, cfg)) return;
    if (senderId && selfId != null && String(senderId) === String(selfId)) return;
    const pokeChannel = event?._channel === 'wechat' ? 'wechat' : 'qq';
    let key;
    let kind;
    let id;
    if (groupId != null) {
      kind = 'group';
      id = String(groupId);
      key = convKey('group', id, pokeChannel);
    } else {
      kind = 'private';
      const peer = event.user_id ?? senderId;
      if (!peer) return;
      id = String(peer);
      key = convKey('private', id, pokeChannel);
    }
    const currentMode = getCurrentMode();
    if (!modeAllowed(key, kind, id, cfg, currentMode, pokeChannel)) return;
    if (currentMode !== 'reserved2') {
      appendActivity(`${key} 收到拍一拍事件（非 reserved2，仅记录）：${senderId} -> ${targetId}`);
      return;
    }
    const targetIsSelf = !!targetId && selfId != null && String(targetId) === String(selfId);
    const isOwner = isPokeOwner(senderId, pokeChannel, cfg);
    if (targetIsSelf && kind === 'group' && await input.rejectPoke?.(key, event, senderId, id, isOwner)) return;
    const POKE_MEMBER_NAME_BUDGET_MS = 450;
    let sender = senderId;
    if (kind === 'group' && senderId) {
      let pokeTimer: NodeJS.Timeout | null = null;
      try {
        const resolvedName = await Promise.race([
          Promise.resolve(resolveGroupMemberName(Number(id), senderId, pokeChannel)),
          new Promise<string>((resolve) => {
            pokeTimer = setTimeout(() => resolve(''), POKE_MEMBER_NAME_BUDGET_MS);
          }),
        ]);
        sender = resolvedName || senderId;
      } catch (cause) {
        fallbackChannel.publish('bridge.admin-legacy-and-poke:fallback:handlePokeNoticeImpl.race', cause);
      } finally {
        if (pokeTimer) clearTimeout(pokeTimer);
      }
    }
    const msg = appendSocialV2Poke(key, {
      sender,
      userId: senderId || null,
      targetId: targetId || null,
      targetIsSelf,
      isOwner,
      groupId: groupId != null ? String(groupId) : null,
      action: event.action,
      suffix: event.suffix,
    });
    appendActivity(`${key} 拍一拍事件：${msg.text.slice(0, 80)}`);
    if (getCurrentMode() !== 'reserved2') return;
    if (getSocialV2().paused) return;
    if (typeof isPokeBlockedByOverride === 'function' && isPokeBlockedByOverride(key)) return;
    // Issue #262: 群聊拍其他人仅保留拍一拍上下文记录，不触发首次 bootstrap 或 poke 唤醒；
    // 私聊若网关显式上报了 targetId 与 selfId 且目标非自身（如对方拍自己），同样不触发唤醒。
    if (kind === 'group' ? !targetIsSelf : Boolean(targetId) && selfId != null && !targetIsSelf) return;
    const st = getSocialV2State(key);
    if (kind === 'group' && senderId) recordCatchReplyParticipant(st, senderId);
    if (!st.bootstrapSent) {
      st.bootstrapSent = true;
      saveSocialV2State({ key });
      scheduleWakeV2(key, 'bootstrap');
    } else if (st.wakeConfig?.triggers?.poke) {
      scheduleWakeV2(key, 'poke');
    }
  }
  return handlePokeNoticeImpl;
}

export function createAdminLegacyAndPokeHandlers(options: Dependencies) {
  return assembleAdminHandlers({
    commands: pickInbound(options,
      'log', 'getState', 'getApi', 'getSocial',
      'getSocialV2', 'readRoleState', 'resolveSessionRole', 'sendToQQ',
      'allowed', 'sanitizeRoleName', 'writeRoleState', 'ROOT',
      'agyDailySchedule', 'handleAdminModelCommand'),
    activeSession: pickInbound(options,
      'bumpSessionEpoch', 'modelAppliedSessions', 'reverse', 'forgetDeliveryCursor',
      'collectors', 'sendToolSucceededSessions', 'pendingSendToolCalls', 'v2TurnStartAt',
      'turnLeaseNoted', 'toolCallNames', 'pending', 'cancelPendingEntry',
      'queued', 'queuedHintAt', 'sessionPromises', 'drainPromptQueue'),
    conversation: pickInbound(options,
      'messageMediaStore', 'slangWindows', 'slangExtractionCooldowns', 'slangSubmitTimes',
      'cancelSocialTimers', 'clearSocialV2Timers', 'disarmPendingWakeLease', 'selfRefShownSessions',
      'pendingWakeKeys', 'wakeConfigUpdatedKeys', 'markReadCalledKeys', 'wakeConfigMissCount',
      'forgetAgentToken', 'ownerContext', 'seenForwardIds', 'sessionRegistry',
      'saveSocialV2State', 'saveState'),
    shutdown: pickInbound(options,
      'withTimeout', 'DSH_CONTROL_TIMEOUT_MS', 'log', 'sendToQQ'),
    legacy: pickInbound(options,
      'ownerContext', 'isGroupMutedNow', 'log', 'getCurrentMode',
      'getSelfUserId', 'hasAtAllWithoutExplicitSelf', 'SILENT_MARKER', 'DIRECTION_HINT',
      'SPACE_SPLIT_HINT', 'getDshReady', 'sendToQQ', 'feedSlangWindow',
      'sanitizeDisplayName', 'currentRoleHint', 'sanitizeUntrustedText', 'mediaHintFor',
      'appendActivity', 'isSocialEnabled', 'appendRecentMessage', 'socialState',
      'appendSummary', 'triggerActiveDurationExit', 'scheduleSocialReply', 'isDirectAddress',
      'enterActive', 'buildContextBlock', 'deliverPrompt', 'sendQueueHintOnce'),
    poke: pickInbound(options, 'rejectPoke',
      'getSocialV2State', 'isOwnerUser', 'getCurrentMode', 'saveSocialV2State',
      'getSocialV2', 'appendActivity', 'ignoredSender', 'convKey',
      'modeAllowed', 'resolveGroupMemberName', 'appendSocialV2Poke', 'isPokeBlockedByOverride',
      'scheduleWakeV2')
  });
}

export function assembleAdminHandlers(groups: HandlerGroups) {
  const { commands, legacy, poke, ...reset } = groups;
  return {
    handleAdminSlashCommand: createAdminHandler(commands, reset),
    routeNonV2IncomingMessage: createLegacyHandler(legacy),
    handlePokeNoticeImpl: createPokeHandler(poke),
  };
}

async function roleAvailable(file:string) {
  try { return (await fs.promises.stat(file)).isFile(); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code==='ENOENT') return false;
    throw err;
  }
}
