import type { safeParseJsonArray as parseArray } from './profile-json.js';
import type { filterEventsWithAntiFeedbackFirewall } from './text-and-member-heuristics.js';

export type Id = string | number;

export interface Row {
  id: number;
  scope: string;
  created_at: number;
  updated_at: number;
}

export interface Fact extends Row {
  category: string;
  content: string;
  importance: number;
  hits: number;
  owner_uid: string;
  visibility: string;
}

export interface Group extends Row {
  summary: string;
}

export type Events = Parameters<typeof filterEventsWithAntiFeedbackFirewall>[0];

export interface ModelFact {
  ownerUid?: string;
  category?: string;
  factKey?: string;
  content: string;
  hooks?: string[];
  importance?: number;
}

export type Consolidate = (
  options:
    | { groupId: string; userId: string }
    | {
        scope: string;
        events: Events;
      },
) => Promise<{ facts?: ModelFact[]; summary?: string }>;

interface Statement<T> {
  all(...args: Id[]): T[];
  get(...args: Id[]): T | undefined;
  run(...args: Id[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

export interface Ports {
  db: { exec(sql: string): void; prepareCached<T = Row>(sql: string): Statement<T> };
  isClosed?(): boolean;
  log?(message: string): void;
  writeAudit?(action: string, kind: string, scope: string, ref: string, detail: string, time?: number): void;
  expandQqCompatibleScopes(scope: string): string[];
  formatProfileScope(gid: string, uid: string): string;
  isPrivateProfileGroupId(group: string): boolean;
  safeParseJsonArray: typeof parseArray;
  addFact(fact: {
    scope: string;
    kind: string;
    source: string;
    category: string;
    factKey: string;
    ownerUid: string;
    visibility: string;
    content: string;
    hooks: string[] | undefined;
    quote: string | undefined;
    importance: number;
    nowMs: number;
  }): { ok: boolean; merged?: boolean };
  archiveFact(id: number, time: number): boolean;
  consolidateMemberAsync(options: {
    groupId: string | undefined;
    userId: string | undefined;
    nowMs: number;
    llmConsolidate: Consolidate;
    recordDlqOnError: false;
    expectedProfileGen: string;
  }): Promise<{
    ok: boolean;
    reason?: string;
    error?: string;
    llmFallbackReason?: string;
    factsAdded?: number;
  }>;
  markHasSupersededFacts?(): void;
}
