import type { createAffectionAndProfileMethods, ProfileRow } from '../memory/affection-and-profiles.js';
import { blockedProfileText } from '../memory/erasure-guards.js';
import type { createRecallTraces } from '../memory/recall-traces.js';
import type { createSelfPromisesAndHistoryMethods } from '../memory/self-promises-and-history.js';
import type {
  buildClusterWhereSql as clusterSql,
  createIdentityLinkHelpers,
} from '../memory/sqlite-identity-and-epochs.js';
import type { createWikiDlqAndRelationMethods } from '../memory/wiki-dlq-and-relations.js';

export type Id = string | number;
export type Profile = ProfileRow & {
  first_met_at: number;
  profile_gen: string;
  _syntheticBootstrap?: boolean;
};
export type Fact = {
  id: number;
  scope: string;
  kind: string;
  owner_uid: string;
  visibility: string;
  event_date: string;
  quote: string;
  importance: number;
  hits: number;
  first_era: number;
  intrinsic_weight: number;
  updated_at: number;
  created_at: number;
  content: string;
  factKey: string;
  category: string;
  no_inject: number;
};
export type Row = { id: number; scope: string; created_at: number };
export type Conflict = Row &
  Record<
    'left_fact_id' | 'right_fact_id' | 'l_imp' | 'l_hits' | 'l_ts' | 'r_imp' | 'r_hits' | 'r_ts',
    number
  >;
export type Trace = Row & { query: string; hit_count: number; preview: string; speaker_id: string };
export type Audit = Row & { action: string; kind: string; target_id: string; detail: string };
export type EventRow = Row & {
  group_id: string;
  user_id: string;
  nickname: string;
  is_self: number;
  text: string;
  cnt: number;
  c: number;
  wm_id: number;
  pending_cnt: number;
};
export type Watermark = { scope: string; last_event_id: number };
export type Relation = Row & {
  owner_uid: string;
  target_uid: string;
  target_name: string;
  relation: string;
  note: string;
};
export type Evidence = { ep: Fact; date: string; quote: string; eventId: number };
export type Dialogue = {
  id: number;
  scope: string;
  groupId: string;
  userId: string;
  nickname: string;
  text: string;
  isSelf: boolean;
  createdAt: number;
};
export type Peer = { userId: string; nickname: string };
export type Bundle = {
  ownEvents: Dialogue[];
  mentionEvents: Dialogue[];
  dialogueEvents: Dialogue[];
  peerDirectory: Peer[];
};
export type ModelFact = {
  ownerUid?: string;
  kind?: string;
  content: string;
  category?: string;
  factKey?: string;
  importance?: number;
  eventDate?: string;
  occurredAt?: string;
  hooks?: string[];
};
export interface ModelResult {
  facts?: ModelFact[];
  summary?: string;
  relation?: string;
  relations?: { targetUid: string; targetName: string; relation: string; note?: string }[];
  tags?: string[];
  aliases?: string[];
  jokes?: string[];
  skipped?: boolean;
}
export type Sanitize = (
  events: Dialogue[],
) => Promise<{ events: Dialogue[]; strippedSelfSpeculation?: number }>;
export type Embed = (query: string) => Promise<number[] | null>;
export interface Sleep {
  nowMs?: number;
  maxRawEvents?: number;
  llmConsolidate?: ((request: { scope: string; events: Dialogue[] }) => Promise<ModelResult>) | null;
  embedFn?: Embed | null;
  embedModel?: string;
  maxScopes?: number;
  batchSize?: number;
  maxBatchesPerScope?: number;
  maxTotalBatches?: number;
  offThreadSanitizeFn?: Sanitize | null;
}
export interface Member {
  groupId?: string;
  userId?: string;
  nowMs?: number;
  llmResult?: ModelResult | null;
  forceOverwrite?: boolean;
  allowBootstrapPrivate?: boolean;
  requireAbsentBeforeBootstrap?: boolean;
  expectedProfileGen?: string;
  pageBundle?: Bundle | null;
}
export interface AsyncMember extends Member {
  drainAllBatches?: boolean;
  resetWatermark?: boolean;
  maxBatches?: number;
  batchIndex?: number;
  onProgress?:(row:{batchesProcessed:number;totalProcessedEvents:number;remaining:number})=>void;
  llmConsolidate?:
    | ((input: {
        groupId: string;
        userId: string;
        nickname: string;
        batchMeta?: {batchIndex:number;ownCount:number;dialogueCount:number;fromTs:number;toTs:number};
        messages: { text: string; ts: number }[];
        dialogueEvents: Dialogue[];
        peerDirectory: Peer[];
        existingFacts: Fact[];
        stats: { msgCount: number; interactionCount: number; affinity: number };
        currentProfile: {
          scope: string;
          relation: string;
          summary: string;
          aliases: string[];
          tags: string[];
          jokes: string[];
        };
      }) => Promise<ModelResult>)
    | null;
  recordDlqOnError?: boolean;
  requireLlmEvents?: boolean;
  offThreadSanitizeFn?: Sanitize | null;
}
export interface Statement<T> {
  get(...args: Id[]): T | undefined;
  all(...args: Id[]): T[];
  run(...args: (Id | null)[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}
export type Prepare = <T = Row>(sql: string) => Statement<T>;
export type Epoch = (gid: string, uid: string) => number;
export type Ports = Pick<
  ReturnType<typeof createWikiDlqAndRelationMethods>,
  | 'upsertWikiPageRow'
  | 'synthesizeWikiPagesInTx'
  | 'enqueueDlq'
  | 'getWikiPage'
  | 'rebuildWikiPages'
  | 'getWatermark'
  | 'setWatermark'
  | 'upsertRelation'
  | 'saveGroupMemory'
> &
  Pick<
    ReturnType<typeof createIdentityLinkHelpers>,
    'getIdentityCluster' | 'isMergedOwner' | 'isMergedUser'
  > &
  Pick<
    ReturnType<typeof createSelfPromisesAndHistoryMethods>,
    'rebuildWordGraphForScope' | 'expandQqCompatibleScopes'
  > &
  Pick<ReturnType<typeof createAffectionAndProfileMethods>, 'listMemberEvents' | 'listAffectionLogs'> &
  Pick<ReturnType<typeof createRecallTraces>, 'flushTraces'> & {
    db: { prepareCached: Prepare; exec(sql: string): void } & Parameters<typeof blockedProfileText>[0];
    isClosed(): boolean;
    markHasSupersededFacts(): void;
    prepareCached: Prepare;
    isWechatGroupId(group: string): boolean;
    isPrivateProfileGroupId(group: string): boolean;
    formatProfileScope(group: string, user: string): string;
    buildClusterWhereSql: typeof clusterSql;
    getProfileDeleteEpoch?: Epoch;
    pinProfileDeleteEpoch?: Epoch | null;
    unpinProfileDeleteEpoch?(group: string, user: string): void;
    safeParseJsonArray(raw: string | undefined, limit: number): string[];
    writeAudit(action: string, kind: string, scope: string, id: string, detail: string, time?: number): void;
    stmtInsertFact: Pick<Statement<Row>, 'run'>;
    upsertMemoryFactSegFts(id: number, content: string, key: string, hooks: string): void;
    syncOwnerFirstEraFactsInTx(): void;
    maybeRecordConflict(row: Fact, rows: Fact[], now: number, index: Map<number, Set<string>>): number;
    addFact(input: {
      groupSourceIds?: readonly number[];
      scope: string;
      kind: string;
      source: string;
      category: string;
      factKey: string;
      eventDate?: string;
      ownerUid: string;
      visibility: string;
      content: string;
      hooks: string[] | undefined;
      quote: string | undefined;
      importance: number;
      nowMs: number;
    }): { ok: boolean; merged?: boolean; id?: number };
    syncMissingEmbeddings(input: {
      embedFn: Embed;
      modelName: string;
      limit: number;
    }): Promise<{ embedded: number }>;
    prepareRecallStmt(sql: string): { get(...args: Id[]): Record<string, unknown> | undefined };
    log(msg: string): void;
    getEpisodes(): { consolidate(now: number): unknown };
  };
