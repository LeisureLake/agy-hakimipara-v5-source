import type { createRecallScope } from './recall-scope.js';
import type { WordGraph } from '../word-graph.js';

export type Scope = ReturnType<typeof createRecallScope>;

export type Id = string | number;

export type HistoryRow = {
  id: number;
  created_at: number;
  user_id: string;
  nickname: string;
  text: string;
  is_self: number;
};

export type ColumnCount = { c: number };

interface Statement<T> {
  all(...args: Id[]): T[];
  get(...args: Id[]): T | undefined;
  run(...args: Id[]): { lastInsertRowid: number | bigint; changes: number | bigint };
}

export interface Ports extends Scope {
  db: { prepareCached<T = HistoryRow>(sql: string): Statement<T> };
  isClosed?(): boolean;
  getRoleText?: ((scope: string) => string) | null;
  getRoleName?: ((scope: string) => string) | null;
  getSelfAccount?: ((scope: string) => string) | null;
  wordGraphCache?: Map<string, WordGraph | null>;
}

export type HistoryOptions = { scope?: string; eventId?: Id; before?: Id; after?: Id };
