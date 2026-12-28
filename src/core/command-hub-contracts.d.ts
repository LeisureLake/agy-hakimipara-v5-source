import type { buildBuiltinMenuCatalogEntries } from './extensions/menu-metadata.js';

export type Host = {
  socialV2?: NonNullable<NonNullable<Parameters<typeof buildBuiltinMenuCatalogEntries>[0]>['socialV2']> & {
    memoryV2?: object;
  } & Partial<Record<'tabletop' | 'trpg' | 'factCheck' | 'idiomAnalyzer', { allowGroups?: unknown }>>;
};

export type MenuCommand = {
  cmd?: unknown;
  ownerOnly?: unknown;
  scope?: string;
  usage?: unknown;
  desc?: unknown;
};

export type Entry = {
  id: string;
  name?: string;
  enabled?: boolean;
  loadFailed?: boolean;
  builtin?: boolean;
  capsuleLabel?: string;
  description?: string;
  moduleLabel?: string;
  menuGroup?: string;
  menuAliases?: string[];
  tags?: string[];
  commands?: string[];
  menuCommands?: MenuCommand[];
};

export type MenuManager = { list?(): Entry[]; getMenuCatalog?(): Entry[] };

export type Options = {
  cfg?: Host | null;
  extensionManager?: MenuManager | null;
  kind?: string;
  sessionKey?: string;
  platform?: string;
  isOwner?: boolean;
  includeAllScopes?: boolean;
};

export type Command = {
  cmd: string;
  triggers: string[];
  primaryTrigger: string;
  recommended: string;
  triggerKeys: string[];
  aliases: string[];
  usage: string;
  desc: string;
  scope: string;
  ownerOnly: boolean;
  sourceId: string;
  sourceName: string;
  group: string;
  hasConflict?: boolean;
  conflictingTriggers?: string[];
};

export type Menu = {
  id: string;
  name: string;
  group: string;
  description: string;
  aliases: string[];
  tags: string[];
  builtin: boolean;
  commands: Command[];
};
