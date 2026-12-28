import type { createWikiDlqAndRelationMethods } from './wiki-dlq-and-relations.js';
import type { createLexicalRecall } from './lexical-recall.js';

export type Id = string | number;

export type Wiki = ReturnType<typeof createWikiDlqAndRelationMethods>;

export type Recall = ReturnType<typeof createLexicalRecall>['recall'];

type Fact = ReturnType<Recall>[number] & { hits: number; first_era: number };

interface Statement<T> {
  get(...args: Id[]): T | undefined;
  all(...args: Id[]): T[];
  run(...args: Id[]): unknown;
}

export interface Database {
  prepareCached<T = Fact>(sql: string): Statement<T>;
  prepare<T = Fact>(sql: string): Statement<T>;
  exec(sql: string): void;
}

interface Profile {
  groupId: string;
  userId: string;
  nickname: string;
  lastSeenAt: number;
  affinity: number;
  trust: number;
  intimacy: number;
  msgCount: number;
  updatedAt: number;
  relation: string;
  tags: unknown[];
  aliases: unknown[];
  summary: string;
  affinityStage?: { key: string; label: string };
  linkedIdentity?: { qq: string; wechat: string } | null;
}

export interface Base {
  db: Database;
  isClosed(): boolean;
  expandQqCompatibleScopes(scope: string): string[];
}

export interface Profiles extends Base {
  isPrivateProfileGroupId(gid: string): boolean;
  formatProfileScope(gid: string, uid: string): string;
  listProfiles(opts: { groupId: string; limit: number }): Profile[];
}
