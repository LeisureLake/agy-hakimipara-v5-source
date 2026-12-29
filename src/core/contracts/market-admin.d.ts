import type { Fields } from './http.js';
import type { createSoulMarketManager } from '../soul-market.js';
import type { decodeOptionalAvatarDataUrl } from '../role-cocreate-and-share.js';

export type Manager = ReturnType<typeof createSoulMarketManager>;
type Setup = NonNullable<Parameters<typeof createSoulMarketManager>[0]>;
type Memory = ReturnType<typeof import('../memory-sqlite.js').createSqliteMemoryEngine>;
type RoleState = { mode: string; overrides: Record<string, string> };
export type RoleBody = Fields & {
  role?: string;
  name?: string;
  paradigm?: string;
  id?: string;
  fileName?: string;
  avatarCredit?: string;
  data?: string;
  dataBase64?: string;
  imageDataUrl?: string;
  patchMeta?: Fields;
};
export interface Context extends Pick<
  Setup,
  | 'writeRoleContent'
  | 'validateRoleContent'
  | 'refImageStore'
  | 'atomicWriteJson'
  | 'listRoles'
  | 'log'
> {
  ROOT: string;
  STATE_DIR?: string;
  ROLE_SNAPSHOTS_DIR: string;
  readRoleContent(name: string, options?: { fresh?: boolean }): string;
  roleFilePath: (name: string) => string;
  validateRoleName: (name: unknown) => string;
  soulMarket?: Manager;
  soulMarketFetchImpl?: Setup['fetchImpl'];
  roleSummaries?: () => { name: string }[];
  clearSelfRefShownSessions?: () => void;
  setSessionRoleOverride?: (key: string, name: string) => { key?: string };
  readRoleState?: () => RoleState;
  writeRoleState?: (name: string, mode: string, overrides: RoleState['overrides']) => void;
  roleWarnings?: (doc: string) => unknown[];
  roleCoCreateLlmFn?: (input: {
    systemPrompt: string;
    userPrompt: string;
    image: ReturnType<typeof decodeOptionalAvatarDataUrl>;
    timeoutMs: number;
  }) => Promise<string | { rawText?: string; engine?: string }>;
  semanticAux?: {
    chatJson?: (input: { systemPrompt: string; userPrompt: string; timeoutMs: number }) => Promise<unknown>;
  };
  selfUserId?: string;
  getSelfUserId?: () => string;
  bot?: { selfInfo?: { user_id?: string } };
  cfg?: { ownerQQ?: string | number | null };
  hasKnownTokenFragment?: (s: string) => boolean;
  sqliteMemory?: Pick<
    Memory,
    | 'getRoleBond'
    | 'listRoleDiaries'
    | 'listRoleBonds'
    | 'upsertRoleBond'
    | 'addRoleDiaryEntry'
    | 'deleteRoleDiaryEntry'
  >;
}
