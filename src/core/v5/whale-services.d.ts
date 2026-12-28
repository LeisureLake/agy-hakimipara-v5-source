import type { GatewayConfig, Webhook } from '../whale/send-permission-and-status.js';
import type { WhaleServices } from './whale-context.js';
import type { Body, Fields } from './whale-types.js';

export type InboundServices = WhaleServices & {
  isCandidateAllowedByWhitelist: (kind: 'group' | 'private', candidates: unknown[], cfg: GatewayConfig) => boolean;
};

export type InboundHandler = (
  body: Body, wCfg: Webhook, options?: { isLoopback?: boolean }
) => Promise<{ status: number; payload: Fields }>;
