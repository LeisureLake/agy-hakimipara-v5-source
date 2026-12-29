import type { ToolsetOptions, ToolDefinition } from '../external-chat-tools.js';
import type { normalizeExternalApiConfig } from './external-config.js';
import type { ExternalConversationStore } from './external-history.js';
import type { Fields, History } from './external-model.js';
export type { Fields, Reasoning, Draft, History, Entry, Turn } from './external-model.js';
export type Config = ReturnType<typeof normalizeExternalApiConfig>;
export type Usage = {
  input_tokens: number;
  cache_read_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  total_tokens: number;
  cacheKnown?: boolean;
  estimated?: boolean;
};
export type RawUsage = Fields & {
  prompt_tokens_details?: { cached_tokens?: number };
  completion_tokens_details?: { reasoning_tokens?: number };
};
export type ToolCall = { callId: string; name: string; args: Fields };
export type Executor = (call: ToolCall) => Promise<unknown>;
export type EventHook = ((event: Fields) => void) | null;
export type Hooks = {
  onToolCall?: ((event: Fields & { stepIndex: number }) => void) | null;
  onToolResult?: ((event: Fields & { stepIndex: number }) => void) | null;
  onThinking?: ((delta: string) => void) | null;
  onTextDelta?: ((delta: string, index: number, full: string) => void) | null;
};
export type RequestOptions = Hooks & {
  extCfg: Config;
  model: string;
  systemInstruction: string;
  historyMessages: History[];
  promptText: string;
  images: { mimeType: string; base64: string }[];
  tools?: ToolDefinition[];
  executeToolCall?: Executor | null;
  maxToolRounds?: number;
  isV2EnvelopeTurn?: boolean;
  timeoutMs: number;
  signal: AbortSignal | null;
  fetchImpl: typeof fetch;
  onIntermediateStep?: ((step: Step) => void) | null;
};
export type Step = { stepIndex: number; model: string; usage: Usage; cacheKnown: boolean };
export type AssistantStep = Step & { text: string };
export type TurnOptions = Hooks &
  ToolsetOptions & {
    provider?: string;
    extCfg?: Partial<Config> & { enableBuiltinTools?: boolean | 'auto' };
    conversationStore?: ExternalConversationStore;
    conversationId?: string;
    requestedModel?: string;
    isQuotaFallback?: boolean;
    promptText?: string;
    botImages?: { mimeType: string; base64: string; messageId: string }[] | undefined;
    tools?: ToolDefinition[] | null;
    executeToolCall?: Executor | null;
    enableBuiltinTools?: 'auto' | boolean;
    maxToolRounds?: number;
    timeoutMs?: number;
    turnState?: { aborted?: boolean; cancelClientLs?: (() => Promise<void>) | null } | null;
    timeline?: undefined | { sentAt?: number; textAt?: number; completedAt?: number; tools?: boolean } | null;
    onConversationId?: ((id: string) => void) | null;
    onInit?: EventHook;
    onAssistantStep?: ((step: AssistantStep) => void) | null;
    onInlineHostLookup?: ((ev: Fields) => Promise<{ handled?: boolean; continuationPrompt?: string } | null>) | null;
  };
export type GeminiPart = {
  thoughtSignature?: string;
  functionResponse?: Fields;
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name: string; args?: Fields };
  inlineData?: Fields;
};
export type GeminiFrame = {
  error?: string | { message: string };
  modelVersion?: string;
  usageMetadata?: Fields;
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
};

export type Completion = {
  response: string;
  model: string;
  usage: Usage;
  lastRoundUsage: Usage;
  lastStepPromptTokens: number;
  finalStepIndex: number;
  toolRoundsUsed: number;
  reasoning?: string;
};
