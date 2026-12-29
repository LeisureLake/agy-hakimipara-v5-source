import type { Fallback, SemanticAuxConfig } from './semantic-backend-contracts.js';
import type { JsonMap } from './v5/semantic-json.js';

export type FallbackRef = Pick<Fallback, 'id' | 'baseUrl' | 'model'> & Partial<Fallback>;

export type Settings = Partial<
  Record<keyof SemanticAuxConfig | 'clearMemoryOpenaiApiKey' | 'clearOpenaiApiKey' | 'clearEmbeddingApiKey', unknown>
>;

export interface ChatRequest {
  images?: readonly {mimeType:string;data:string}[];
  systemPrompt?: string;
  userPrompt?: string;
  timeoutMs?: number;
  configOverride?: Settings | null;
  taskKind?: string;
}

export interface ChatResult {
  content: string;
  model: string;
  position?: number;
  reasoning?: string;
}

export type SemanticContext = {
  sourceCfg: () => Settings;
  readCfg: () => SemanticAuxConfig;
  primaryUnchanged: (saved: SemanticAuxConfig) => boolean;
  fetchImpl: typeof fetch;
  log: (message: string) => void;
  antigravityChatFn:
    ((request: { model: string; prompt: string; timeoutMs: number; memoryOnly?:boolean }) => Promise<unknown>) | null;
  antigravityReadyFn: ((options: { force: boolean }) => boolean | Promise<boolean>) | null;
  normalizeOpenaiFallbacks: (raw: unknown, previous: readonly FallbackRef[]) => Fallback[];
  thinkingScope: (value: unknown) => 'all' | 'silence_only';
  normalizeSemanticAuxConfig: (raw?: Settings, existing?: Readonly<SemanticAuxConfig>) => SemanticAuxConfig;
};

export type ChatApi = {
  chat: (options?: ChatRequest) => Promise<string>;
  chatJson: (options?: ChatRequest) => Promise<JsonMap>;
  chatJsonWithMeta: (
    options?: ChatRequest,
  ) => Promise<{ rawText: string; reasoning: string; model: string; latencyMs: number; data: JsonMap }>;
  requestChat: ({
    systemPrompt,
    userPrompt,
    timeoutMs,
    configOverride,
    taskKind,
  }?: ChatRequest) => Promise<ChatResult>;
  parseChatJson: (raw: string) => JsonMap;
};
