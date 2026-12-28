import type { BUILTIN_TURTLE_SOUPS, BUILTIN_UNDERCOVER_PAIRS } from './tabletop-builtin-bank.js';

export type Row = Record<string, unknown>;

export type Soup = Omit<(typeof BUILTIN_TURTLE_SOUPS)[number], 'hints'> & {
  hints: string[];
  custom?: boolean;
};

type Pair = (typeof BUILTIN_UNDERCOVER_PAIRS)[number] & { custom?: boolean };

export type Pack = {
  id: string;
  fileName: string;
  title: string;
  soups: Soup[];
  pairs: Pair[];
  updatedAt: number;
};

export type Settings = Row & { enabledGames?: Record<string, unknown>; allowGroups?: string[] };

export type Player = {
  name: string;
  userId: string;
  alive: boolean;
  seatNo: number;
  role?: string;
  word?: string;
};

type BaseTable = {
  votes?: Map<string, number>;
  sessionKey: string;
  hostName: string;
  hostId: string;
  phase: string;
  startedAt: number;
  lastActiveAt: number;
  idleTimeoutMs?: number;
  customIdleTimeoutMs: number;
  idleTimer: NodeJS.Timeout | null;
  expiresAt?: number;
  seatedPlayers: Map<string, Player>;
};

export type Turtle = BaseTable & {
  gameType: 'turtle_soup';
  soup: Soup;
  questionCount: number;
  hintsUsed: number;
  history: { seatNo: number; name: string; q: string }[];
};

export type Bomb = BaseTable & {
  gameType: 'number_bomb';
  lowBound: number;
  highBound: number;
  bombNumber: number;
  questionCount: number;
};

export type Undercover = BaseTable & {
  gameType: 'undercover';
  round: number;
  enableBlank: boolean;
  categoryFilter: string;
  pair: { id: string; category: string; civilianWord: string; undercoverWord: string } | null;
  turnOrder: string[];
  turnCursor: number;
  roundDescriptions: { seatNo: number; name: string; text: string }[];
  votes: Map<string, number>;
  hadTieThisRound: boolean;
  tieCandidates: number[] | null;
};

export type Table = Turtle | Bomb | Undercover;

export type TableReply = {
  handled: boolean;
  publicReply?: string;
  privateReplies?: { userId: string; seatNo: number; name: string; isDealCard?: boolean; text: string }[];
  targetSessionKey?: string;
  aiHostDirective?: string;
};
