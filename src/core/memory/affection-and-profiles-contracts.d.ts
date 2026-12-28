import type {
  createIdentityLinkHelpers,
  buildClusterWhereSql as clusterSql,
} from './sqlite-identity-and-epochs.js';
import type { noteProfileTextEdit } from './erasure-guards.js';
import type { normalizeAffectionConfig } from '../affection-system.js';

export type Id = string | number;

type Strings<K extends string> = Record<K, string>;

type Numbers<K extends string> = Record<K, number>;

export type ProfileRow = Strings<
  | 'group_id'
  | 'user_id'
  | 'nickname'
  | 'dm_summary'
  | 'dm_summary_source'
  | 'dm_relation'
  | 'dm_relation_source'
  | 'summary'
  | 'summary_source'
  | 'tags_json'
  | 'aliases_json'
  | 'jokes_json'
  | 'archived_jokes_json'
  | 'relation'
  | 'relation_source'
  | 'dm_nickname'
  | 'affinity_note'
  | 'emotion_imprint_json'
  | 'milestones_json'
  | 'last_interaction_date'
> &
  Numbers<
    | 'nickname_locked'
    | 'affinity'
    | 'affinity_locked'
    | 'affinity_updated_at'
    | 'msg_count'
    | 'interaction_count'
    | 'trust'
    | 'intimacy'
    | 'streak_days'
    | 'last_seen_at'
    | 'updated_at'
    | 'consolidated_at'
  >;

export type Activity = Strings<'scope' | 'group_id' | 'user_id' | 'nickname' | 'text'> &
  Numbers<'id' | 'is_self' | 'created_at'>;

export type Log = Strings<
  | 'user_id'
  | 'group_id'
  | 'scope'
  | 'nickname'
  | 'source'
  | 'stage_key'
  | 'stage_label'
  | 'damper_note'
  | 'reason'
  | 'date_str'
> &
  Numbers<
    | 'id'
    | 'raw_delta'
    | 'applied_delta'
    | 'before_score'
    | 'after_score'
    | 'damped'
    | 'created_at'
    | 'cnt'
    | 'dropSum'
  >;

export interface Update {
  groupId?: string;
  userId?: string;
  nickname?: string | undefined;
  nicknameLocked?: boolean;
  summary?: string | undefined;
  tags?: string[] | null;
  aliases?: string[] | null;
  relation?: string;
  dmNickname?: string;
  dmRelation?: string;
  dmSummary?: string;
  jokes?: string[] | null;
  archivedJokes?: string[] | null;
  affinity?: number | '';
  affinityLocked?: boolean;
  affinityNote?: string;
  nowMs?: number;
}

interface Statement<T> {
  get(...params: Id[]): T | undefined;
  all(...params: Id[]): T[];
  run(...params: (Id | null)[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

export type Ports = Pick<
  ReturnType<typeof createIdentityLinkHelpers>,
  'isMergedOwner' | 'isMergedUser' | 'createIdentitySnapshot' | 'findIdentityLink' | 'getIdentityCluster'
> & {
  db: { prepareCached<T = ProfileRow>(sql: string): Statement<T>; exec(sql: string): void } & Parameters<
    typeof noteProfileTextEdit
  >[0];
  isClosed(): boolean;
  getMoodState?(): { valence: number } | null;
  getAffectionConfig(): ReturnType<typeof normalizeAffectionConfig>;
  safeParseJsonArray(raw: string | undefined, max: number): unknown[];
  isPrivateProfileGroupId(group: string): boolean;
  isWechatGroupId(group: string): boolean;
  formatProfileScope(group: string, user: string): string;
  buildClusterWhereSql: typeof clusterSql;
  syncUserAffectionRows(uid: string, row: ProfileRow, gid: string): void;
  markProfileDeleted?(gid: string, uid: string): number;
  writeAudit(action: string, kind: string, scope: string, id: string, label: string, time?: number): void;
};
