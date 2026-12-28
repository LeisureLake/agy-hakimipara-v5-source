import type { SLANG_KIND, SLANG_STATUS } from './v5/slang-scope.js';

export type SlangStatus = (typeof SLANG_STATUS)[keyof typeof SLANG_STATUS];

export type SlangKind = (typeof SLANG_KIND)[keyof typeof SLANG_KIND];

export type Evidence =
  string | ({ text: string; key?: string; sender?: string; time?: number } & Record<string, unknown>);

export interface Entry {
  id: string;
  content: string;
  meaning: string;
  usage: string;
  example: string;
  risk: string;
  kind: SlangKind;
  replyHint: string;
  status: SlangStatus;
  source: 'manual' | 'ai';
  scope: string;
  count: number;
  goodCount: number;
  coldCount: number;
  updatedAt: string;
  createdAt: string;
  lastInferenceCount: number;
  sources: string[];
  evidence: Evidence[];
}

export type VectorScores = Map<string, number> | Record<string, number> | null;

export interface SlangPromptOptions {
  contextQuery?: string;
  vectorScores?: VectorScores;
  rng?: () => number;
  nowMs?: number;
  disableRotation?: boolean;
  matchOnly?: boolean;
}
