import type { Settings, Soup, Undercover, Turtle, Table } from './tabletop-games-contracts.js';

export type Config = {
  enabled: boolean;
  allowGroups: string[];
  idleTimeoutMinutes: number;
  aiHost: boolean;
  enabledGames: { turtle_soup: boolean; undercover: boolean; number_bomb: boolean };
  allowPrefixlessTrigger: boolean;
};

export type TableOperations = {
  tables: Map<string, Table>;
  pickSoup: (sessionKey: string, filterKeyword?: string) => Soup;
  pickUndercoverPair: (
    sessionKey: string,
    filterCategory?: string,
  ) => { id: string; category: string; civilianWord: string; undercoverWord: string };
  disbandTable: (
    sessionKey: string,
    { reason, actorName }?: { reason?: string | undefined; actorName?: string | undefined },
  ) =>
    | { ok: boolean; existed: boolean; publicReply: string; gameType?: never }
    | {
        ok: boolean;
        existed: boolean;
        publicReply: string;
        gameType: 'turtle_soup' | 'undercover' | 'number_bomb';
      };
  persistActiveTables: () => void;
  destroyTable: (sessionKey: string) => Table | null;
  touchTableTimer: (table: Table, cfg?: Settings) => void;
  buildHelpText: (cfg?: Settings) => string;
  formatSoupCard: (table: Turtle, { header }?: { header?: string | undefined }) => string;
  formatEnabledGamesStartHint: (cfg?: Settings) => string;
  nextSeatNumber: (table: Table) => number;
  tallyUndercoverVotes: (table: Undercover) => string;
  handlePrivateDmMessage: ({
    raw,
    uid,
    cfg,
  }: {
    raw: string;
    uid: string;
    cfg: Config;
  }) =>
    | { handled: boolean; publicReply?: never; targetSessionKey?: never; privateReplies?: never }
    | { handled: boolean; publicReply: string; targetSessionKey?: never; privateReplies?: never }
    | {
        handled: boolean;
        targetSessionKey: string;
        publicReply: string;
        privateReplies: { userId: string; seatNo: number; name: string; text: string }[];
      };
  isOocRemark: (text?: string) => boolean;
  isTabletopGameEnabled: (gameType: string, config?: Settings) => boolean;
};
