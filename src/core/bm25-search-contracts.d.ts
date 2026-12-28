import type { CLARITY_LABELS } from './v5/clarity-labels.js';

export type Id = string | number;

export interface TextOptions<T> {
  getText?: (item: T) => string;
  getDocumentKey?: ((item: T) => unknown) | undefined;
}

export interface FusionOptions<T> extends TextOptions<T> {
  limit?: number;
  rrfK?: number;
  mmrLambda?: number;
  getId?: (item: T, index: number) => Id;
  getDecay?: (item: T) => number;
}

export interface DocumentStats {
  length: number;
  wordTokens: Set<string>;
  tf: Map<string, number>;
}

export interface Entry<T> {
  item: T;
  key: string;
  rrfScore: number;
  decay: number;
}

export interface Candidate<T> extends Entry<T> {
  score: number;
  tokens: Set<string>;
  maxSimilarity: number;
}

export type Fact = {
  importance?: number;
  hits?: number;
  updated_at?: number;
  updatedAt?: number;
  created_at?: number;
  createdAt?: number;
  first_era?: number | boolean;
  firstEra?: boolean;
  firstEraProtected?: boolean;
  content?: string;
  fact_key?: string;
  factKey?: string;
};

export type Tier = keyof typeof CLARITY_LABELS;

export interface Clarity {
  tier: Tier;
  label: string;
  retentionScore: number;
  baseDecay: number;
  firstEraProtected: boolean;
}
