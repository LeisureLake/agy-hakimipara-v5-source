import type { Router, Candidate } from '../remote-task-routing.js';
import os from 'node:os';
import { createStandbyClientLsCascade, executeClientLsTurn } from '../client-ls-runner.js';
import { executeAgyCliPrintTurn, resolveAgyBinary } from '../agy-client.js';
import { detectDesktopIntervention } from '../remote-task-routing.js';
import { normalizeRemoteTaskConfig } from '../remote-task/command-and-prompt.js';

export type Fields = Record<string, unknown>;
export type Id = string | number;
export type State = { aborted: boolean; cancelClientLs: (() => unknown) | null; wakeQueue: (() => void) | null };
export type Task = {
  taskId: string;
  taskToken: string;
  originKey: string;
  platform: string;
  userId: string;
  taskText: string;
  rootTaskId: string;
  parentTaskId: string;
  subject: string;
  routingReason: string;
  reusedConversation: boolean;
  archiveConversation: boolean;
  model: string;
  status: string;
  deliveryStatus?: 'pending' | 'delivered' | 'partial' | 'failed' | 'unknown';
  phase: string;
  taintReasons: Set<string>;
  standbySource: string;
  conversationId: string;
  createdAt: number;
  lastActivityAt: number;
  firstBubbleAt: number;
  finishedAt: number;
  tokenExpiresAt: number;
  revoked: boolean;
  sentToOriginViaTool: number;
  error: string;
  timings: object | null;
  waitPriorPromise: Promise<unknown> | null;
  settledChain: Promise<void> | null;
  turnState: State;
  promise: Promise<unknown> | null;
};
export type Multi = {
  active: boolean;
  paused: boolean;
  taskId: string;
  rootTaskId: string;
  conversationId: string;
  model: string;
  userId: string;
  updatedAt: number;
};
export type SessionTarget = { key: string; platform: string; kind: string; id: string; name: string };
export type Standby = {
  cascadeId: string;
  cascadeConfig: object | null;
  resolvedModelId: string;
  createdAt: number;
};
export type DecisionAnswer = {
  ok: boolean;
  error?: string;
  decisionId?: string;
  timedOut?: boolean;
  decision?: string;
  approved?: boolean;
  selectedOption?: string | null | undefined;
  rawAnswer?: string;
  selectedIndex?: number | null | undefined;
  taskId?: string;
  cancelled?: boolean;
};
export type Pending = {
  decisionId: string;
  taskId: string;
  sessionKey: string;
  question: string;
  options: string[];
  taintEnforced: boolean;
  status: string;
  createdAt: number;
  expiresAt: number;
  resolve: (result: DecisionAnswer) => void;
  timer: NodeJS.Timeout | null;
};
export type Config = {
  ownerQQ?: Id;
  adminQQs?: Id[];
  remoteTask?: Partial<ReturnType<typeof normalizeRemoteTaskConfig>>;
  agy?: { binaryPath?: string; backendMode?: string; model?: string; effort?: string };
  semanticAux?: { enabled?: boolean };
};
export type Request = {
  key: string;
  kind: string;
  incomingChannel?: string;
  userId: Id;
  plainContent: string;
  isOwner?: boolean;
  forwardIds?: unknown[];
  quotedNonOwner?: boolean;
  quotedMessageId?: Id | null;
  hasMedia?: boolean;
  cfg?: Config;
};
export type Dispatch = {
  originKey: string;
  platform?: string;
  userId?: Id;
  taskText: string;
  modelOverride?: string | undefined;
  initialTaintReasons?: string[];
  reuseTarget?: Partial<Candidate> | null | undefined;
  routingReason?: string;
};
export type Conversation = {
  messages?: Fields[];
  recentMessages?: Fields[];
  unread?: Fields[];
  groupName?: string;
  peerName?: string;
  title?: string;
};
export type Response = { response?: string; conversationId?: string; timings?: object; aborted?: boolean };
export type Run = (opts: Fields & { rawEnvelope: true; registerSandbox: false; onConversationId: (id: string) => void }) => Promise<Response>;
export type Resolved =
  | { target: SessionTarget; error?: never; ambiguous?: never }
  | { target?: never; error: string; ambiguous?: never }
  | { target?: never; error?: never; ambiguous: SessionTarget[] };
export type Command = {
  kind: string;
  isSlash?: boolean;
  taskText?: string;
  modelOverride?: string;
  fresh?: boolean;
  refTaskId?: string;
  taskId?: string;
  answer?: string;
  decisionId?: string;
};
export type Ports = {
  ROOT?: string;
  stateDir?: string;
  workspaceDir?: string;
  homeDir?: string;
  fetchImpl?: typeof fetch;
  getCfg?: () => Config;
  sendToQQ?: (key: string, text: string, opts: { ai: boolean; onSentMessageId: ((id: Id) => void) | null }) => Promise<unknown>;
  getSocialV2?: () => { conversations?: ReadonlyMap<string, Conversation> };
  getBot?: () => {
    getFriendList?: (options: { timeoutMs: number }) => Promise<unknown>;
    getGroupList?: (options: { timeoutMs: number }) => Promise<unknown>;
  } | null;
  sqliteMemory?: object | null;
  semanticAux?: { chatJson?: (params: Fields) => Promise<unknown> } | null;
  routeSessionFn?: Router | null;
  inspectDesktopInputFn?: typeof detectDesktopIntervention;
  executeClientLsTurnFn?: Run;
  createStandbyCascadeFn?: (input: Fields) => Promise<{
    ok?: boolean;
    cascadeId?: string;
    cascadeConfig?: object | null;
    resolvedModelId?: string;
    createdAt?: number;
  }>;
  executeAgyCliTurnFn?: typeof executeAgyCliPrintTurn;
  resolveAgyBinaryFn?: typeof resolveAgyBinary;
  redactSensitiveText?: (text: string) => string;
  onTaskResultDelivered?: ((task: Task, summary: string) => void) | null;
  appendActivity?: (text: string) => void;
  log?: (text: string) => void;
};
export type DecisionRequest = {
  task: Task;
  targetKey?: string;
  question?: string | undefined;
  options?: unknown[] | undefined;
  timeoutSeconds?: number | undefined;
  taintEnforced?: boolean;
  taintActionSummary?: string;
};
export type OwnerRequest = {
  sessionKey?: string;
  userId?: Id;
  action?: string;
  taskText?: string;
  modelOverride?: string;
  fresh?: boolean;
  taskId?: string;
  cfg?: Config;
};
export type Delivery = {
  message_id?: Id | boolean;
  messageId?: Id | boolean;
  data?: { message_id?: Id | boolean };
};
export function resolveRunnerOptions({
  ROOT = '',
  stateDir = '',
  workspaceDir = '',
  homeDir = os.homedir(),
  fetchImpl = fetch,
  getCfg = () => ({}),
  sendToQQ = async () => true,
  getSocialV2 = () => ({ conversations: new Map() }),
  getBot = () => null,
  semanticAux = null,
  routeSessionFn = null,
  inspectDesktopInputFn = detectDesktopIntervention,
  executeClientLsTurnFn = executeClientLsTurn,
  createStandbyCascadeFn = createStandbyClientLsCascade,
  executeAgyCliTurnFn = executeAgyCliPrintTurn,
  resolveAgyBinaryFn = resolveAgyBinary,
  redactSensitiveText = (s) => String(s ?? ''),
  onTaskResultDelivered = null,
  appendActivity = () => {},
  log = () => {},
}: Ports = {}) {
  return {
    ROOT,
    stateDir,
    workspaceDir,
    homeDir,
    fetchImpl,
    getCfg,
    sendToQQ,
    getSocialV2,
    getBot,
    semanticAux,
    routeSessionFn,
    inspectDesktopInputFn,
    executeClientLsTurnFn,
    createStandbyCascadeFn,
    executeAgyCliTurnFn,
    resolveAgyBinaryFn,
    redactSensitiveText,
    onTaskResultDelivered,
    appendActivity,
    log,
  };
}
export type Options = ReturnType<typeof resolveRunnerOptions>;
