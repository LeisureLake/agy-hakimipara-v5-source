import { createClientSessionApi, ensureClientLsSlimMcpConfigSynced } from './client-session.js';
import type { Endpoint } from '../client-ls/model-catalog-and-bootstrap.js';
import { archiveWriter, shouldDeferArchiveUntilIdle } from '../client-ls-maintenance.js';
import os from 'node:os';
import { performanceOptions } from '../turn-performance.js';
import { extractSafeSentencePrefix } from './fast-envelope.js';

export type Fields = Record<string, unknown>;

type Timeline = NonNullable<NonNullable<Parameters<typeof archiveWriter>[1]>['timeline']> & {
  sentAt?: number;
  retryCount?: number;
  confirmedAt?: number;
  fresh?: boolean;
  model?: string;
  tools?: boolean;
  textAt?: number;
  completedAt?: number;
};

export type Archive = ReturnType<typeof archiveWriter> & { background?: Promise<void> };

type TurnState = {
  aborted?: boolean;
  _canceledConvIds?: Set<string>;
  cancelClientLs?: (() => Promise<void>) | null;
};

export type TurnFailure = Error & {
  status?: number;
  firstOutputStallTripped?: boolean;
  elapsedMs?: number;
  endpoint: Endpoint;
  conversationId?: string;
};

export type Guard = { stepIdx: number; thinkingChars: number; thinkingSeconds: number };

export type Tool = {
  plannerStep: number;
  syntheticStep: number;
  rawName: string;
  startedAt: number;
  timeoutMs: number;
  isImageSendTool: boolean;
};

type Usage = {
  input_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

type AssistantStep = {
  cacheKnown: boolean;
  stepIndex: number;
  text: string;
  model: string;
  usage: Usage | undefined;
};

type ToolInfo = {
  name?: string;
  parameters?: Fields;
  output?: string;
  error?: string | undefined;
  durationSeconds?: number;
};

export type ClientTurnOptions = {
  perf?: object;
  timeline?: Timeline | null | undefined;
  hasForegroundWaiter?: () => boolean;
  hotLookupContinuation?: boolean;
  workspaceDir?: string;
  stateDir?: string;
  conversationId?: string | null | undefined;
  sessionKey?: string;
  model?: string;
  promptText?: string;
  guidedWake?: boolean;
  timeoutMs?: number;
  turnState?: TurnState;
  onConversationId?: (id: string) => void;
  onInit?: (e: { conversationId: string; model: string }) => void;
  onThinking?: (text: string, idx: number) => void;
  onTextDelta?: (delta: string, idx: number, full: string) => void;
  onToolCall?: (step: number, name: string, tool: ToolInfo) => void;
  onToolResult?: (step: number, name: string, tool: ToolInfo, isError: boolean) => void;
  onAssistantStep?: (step: AssistantStep) => void;
  fetchImpl?: typeof fetch;
  homeDir?: string;
  pollIntervalMs?: number;
  approvalCheckIntervalMs?: number;
  liveThinkingProbeIntervalMs?: number;
  maxThinkingMs?: number;
  maxThinkingChars?: number;
  firstOutputStallTimeoutMs?: number | undefined;
  maxFirstOutputStallRetries?: number;
  firstOutputRetryDelayMs?: number;
  reasoningEffort?: string;
  contextPromptTokens?: number;
  _isFirstOutputRetry?: boolean;
  toolStallTimeoutMs?: number;
  toolStallSlowTimeoutMs?: number;
  asyncImageGraceMs?: number;
  standbyBootstrap?: boolean;
  standbyCascadeConfig?: object | null;
  rawEnvelope?: boolean;
  registerSandbox?: boolean;
  customTitle?: string;
  customTags?: string[] | null;
  archiveConversation?: boolean;
  deleteCompletedSemanticTurn?: boolean;
  onWaitingApproval?: ((opts: { conversationId: string; title: string }) => void) | null;
  endpointOverride?: Endpoint | null;
  log?: (s: string) => void;
};

export type TurnInput = ClientTurnOptions & {
  perf: ReturnType<typeof performanceOptions>;
  timeline: Timeline;
  archive: Archive;
};

export const integration = await import('../client-ls/model-catalog-and-bootstrap.js');

export const hasClientIntegration = typeof integration.setClientLsHost !== 'function';

export const { callClientLsRpc, discoverClientLanguageServer } = integration;
export const {
  createTrajectoryProbe,
  bindSandboxRegistrationHandlers,
  fetchClientLsQuotaSummary,
  fetchClientCascadeModelCatalog,
  buildCascadeConfigForModel,
  probeClientLsAvailableModels,
  getCachedOnebotMcpServerName,
  ensureOnebotMcpReady,
  prewarmClientLsSessionEnv,
  createStandbyClientLsCascade,
  refreshClientLsOnebotMcp,
  probeClientLsSpeedupHealth,
  createClientConversationWithFallback,
  writeConversationAnnotations,
  setClientConversationArchived,
  archiveClientConversationOnEndpoint,
  archiveClientConversationQuietly,
  pruneRotatedArchiveQuietly,
} = hasClientIntegration
  ? createClientSessionApi({
      createTransportProbe: integration.createTrajectoryProbe,
      callClientLsRpc,
      discoverClientLanguageServer,
      ensureClientLsSlimMcpConfigSynced,
    })
  : integration;
export function hasPendingGuidedBubble(text: unknown) {
  if (typeof text !== 'string' || text.length > 360) return false;
  const match = /^\s*<cat-reply\b(?<attrs>[^>]{1,220})>(?<body>[^<>&\x00-\x1f|{}[\]\x60]+)(?<tail>.*)$/u.exec(text);
  if (!match) return false;
  const { attrs, body, tail } = match.groups as { attrs: string; body: string; tail: string };
  const seqMatch = /(?:^|\s)seq=(["'])(?<seq>\d+)\1/.exec(attrs);
  if (!seqMatch) return false;
  const seqNum = Number(seqMatch.groups!.seq);
  if (!Number.isSafeInteger(seqNum) || seqNum <= 0) return false;
  const strippedAttrs = attrs
    .replace(/\s+(?:seq|reply|quote|at)=(["'])-?\d+\1/g, '')
    .replace(/\s+(?:sticker|kaomoji|affection|poke|voice)=(["'])[^"<>]{0,80}\1/g, '')
    .trim();
  if (strippedAttrs.length > 0) return false;
  if (body.length > 160 || !body.trim()) return false;
  if (tail !== '|' && (tail === '</cat-reply>' || !'</cat-reply>'.startsWith(tail))) return false;
  return !extractSafeSentencePrefix(body + tail);
}

export { archiveHintForLegacyCaller as shouldDeferArchiveUntilIdle } from '../client-ls-maintenance.js';

export function normalizeTurnOptions({
  perf,
  timeline,
  archive,
  hasForegroundWaiter,
  workspaceDir = '',
  stateDir = '',
  conversationId: existingConvId,
  sessionKey = '',
  model = 'flash',
  promptText = '',
  guidedWake = false,
  timeoutMs = 600_000,
  turnState = {},
  onConversationId,
  onInit,
  onThinking,
  onTextDelta,
  onToolCall,
  onToolResult,
  onAssistantStep,
  fetchImpl = fetch,
  homeDir = os.homedir(),
  approvalCheckIntervalMs = 2000,
  liveThinkingProbeIntervalMs = 550,
  maxThinkingMs = 75_000,
  maxThinkingChars = 5500,
  firstOutputStallTimeoutMs = undefined,
  reasoningEffort = '',
  contextPromptTokens = 0,
  _isFirstOutputRetry = false,
  toolStallTimeoutMs = 150_000,
  toolStallSlowTimeoutMs = 300_000,
  asyncImageGraceMs = 120_000,
  standbyBootstrap = false,
  standbyCascadeConfig = null,
  rawEnvelope = false,
  registerSandbox = undefined,
  customTitle = '',
  customTags = null,
  archiveConversation = true,
  deleteCompletedSemanticTurn = false,
  onWaitingApproval = null,
  endpointOverride = null,
  log = () => {},
}: TurnInput, pollIntervalMs: number) {
  return {
    discoverClientLanguageServer,
    hasClientIntegration,
    shouldDeferArchiveUntilIdle,
    callClientLsRpc,
    getCachedOnebotMcpServerName,
    buildCascadeConfigForModel,
    archiveClientConversationQuietly,
    ensureOnebotMcpReady,
    fetchClientCascadeModelCatalog,
    createClientConversationWithFallback,
    hasPendingGuidedBubble,
    createTrajectoryProbe,
    perf,
    timeline,
    archive,
    hasForegroundWaiter,
    workspaceDir,
    stateDir,
    existingConvId,
    sessionKey,
    model,
    promptText,
    guidedWake,
    timeoutMs,
    turnState,
    onConversationId,
    onInit,
    onThinking,
    onTextDelta,
    onToolCall,
    onToolResult,
    onAssistantStep,
    fetchImpl,
    homeDir,
    pollIntervalMs,
    approvalCheckIntervalMs,
    liveThinkingProbeIntervalMs,
    maxThinkingMs,
    maxThinkingChars,
    firstOutputStallTimeoutMs,
    reasoningEffort,
    contextPromptTokens,
    _isFirstOutputRetry,
    toolStallTimeoutMs,
    toolStallSlowTimeoutMs,
    asyncImageGraceMs,
    standbyBootstrap,
    standbyCascadeConfig,
    rawEnvelope,
    registerSandbox,
    customTitle,
    customTags,
    archiveConversation,
    deleteCompletedSemanticTurn,
    onWaitingApproval,
    endpointOverride,
    log,
  };
}

export type TurnOptions = ReturnType<typeof normalizeTurnOptions>;
