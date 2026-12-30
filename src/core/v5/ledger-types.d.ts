import type { Buckets } from '../model-prices.js';
export type Meta = {
  sessionId: string;
  key: string | undefined;
  model: string | undefined;
  provider: string | undefined;
  buckets: Buckets;
};
export type Base = Meta & { seq: number; t: number };
export type Axis = { billCost?: number | undefined; turn: number; step: number; retry: number; seq: number };
export type Costs = { peak: number; off: number };
export type Tier = keyof Costs | 'mixed' | null;
export type Eviction = Pick<Meta, 'sessionId' | 'key' | 'buckets'> & {
  byTier: Costs;
  cost: number;
  dropped: number;
  maxSeq: number;
  estimated: boolean;
};
