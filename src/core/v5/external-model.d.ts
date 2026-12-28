export type Fields = Record<string, unknown>;
export type Reasoning = {
  name: string;
  effort: string;
  format: string;
  protocol: string;
  budget: number | null;
  vision: boolean;
  choices: readonly string[];
};
export type Draft = { effort?: string; reported?: unknown[] } | null | undefined;
export type History = { role: string; text: string; reasoning?: string | undefined; reasoningFor?: string };
export type Entry = {
  compactCount?: number;
  provider: string;
  model: string;
  messages: History[];
  totalChars: number;
  totalReasoningChars: number;
  updatedAt: number;
};
export type Turn = {
  provider: string;
  model: string;
  userText: string;
  assistantText: string;
  reasoning?: string | undefined;
  reasoningFor?: string;
};
