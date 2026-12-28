import type { Info } from '../client-ls-maintenance.js';

type Fields = Record<string, unknown>;

export interface Endpoint {
  lsVersion?: string;
  version?: string;
  ideVersion?: string;
  address: string;
  [key: string]: unknown;
}

type Plan = { planInfo?: { teamsTier?: string } };

type ModelConfig = Fields & {
  label?: string;
  modelId?: string;
  modelOrAlias?: Fields;
  quotaInfo?: { remainingFraction?: unknown; resetTime?: unknown };
};

export interface QuotaResponse extends Fields, Info {
  clientModelConfigs?: ModelConfig[];
  userStatus?: { planStatus?: Plan };
  planStatus?: Plan;
  clientModelSorts?: Array<{ groups?: Array<{ modelLabels?: string[] }> }>;
  defaultOverrideModelConfig?: { modelOrAlias?: object };
  status?: string;
  trajectory?: { status?: string; steps?: import('./transcript-and-trajectory.js').TrajectoryStep[] };
  states?: Array<{
    spec: { serverName?: string; originalServerName?: string };
    tools?: unknown[];
    status?: string;
  }>;
  response?: QuotaResponse;
  groups?: Array<{
    displayName?: string;
    buckets?: Array<
      Partial<
        Record<
          | 'remainingFraction'
          | 'remaining_fraction'
          | 'bucketId'
          | 'id'
          | 'resetTime'
          | 'reset_time'
          | 'window',
          unknown
        >
      >
    >;
  }>;
}
