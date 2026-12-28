import type { createDesktopPetRuntime, createDesktopPetChatRunner } from '../desktop-pet.js';
import type { Fields, Tools, Request, Response } from './http.js';

type PetChatDeps = Parameters<typeof createDesktopPetChatRunner>[0];

export type DesktopContext = {
  STATE_DIR: string;
  strictStateArtOnly?: boolean;
  cfg: ReturnType<PetChatDeps['getCfg']> & {
    updater?: { repo?: string };
    wechat?: { ownerWechatId?: string };
  };
  petArtExpectedSha256?: string;
  petArtFetchImpl?: typeof fetch;
  petUpstreamFetchImpl?: typeof fetch;
  desktopPetRuntime: ReturnType<typeof createDesktopPetRuntime>;
  appendActivity?: (message: string) => void;
  resolveSessionRole?: (key: string) => string;
  readRoleState?: () => { role?: string };
  currentRoleHintV2?: (key: string) => string;
  currentRoleHint?: (key: string) => string;
  ownerContext?: { isTargetKey?: (key: string) => boolean };
  socialV2?: ReturnType<PetChatDeps['getSocialV2']>;
  isOwnerPrivateSessionKey?: (key: string) => boolean;
  sanitizeUntrustedText?: (text: string) => string;
  sharedMemory?: PetChatDeps['sharedMemory'] & { upsert?: (row: Fields) => unknown };
  sqliteMemory?: {
    addFact?: (row: Fields) => unknown;
    recordEvent: (row: Fields) => unknown;
    applyRoleBondTagsForSession?: (key: string, text: string, options: Fields) => unknown;
    recall: (input: Fields) => Fields[];
    buildRoleBondPromptLines?: (input: Fields) => string[];
  };
  allowed?: (kind: string, id: string | number, cfg: DesktopContext['cfg'], platform: string) => boolean;
  getSocialV2State?: PetChatDeps['getSocialV2State'];
  saveSocialV2State?: () => unknown;
  launchPetWindow?: (url: string) => { ok: boolean; mode?: string };
  getBoundBridgePort?: () => number;
  boundBridgePort?: number;
  getConsoleToken?: () => string;
  consoleToken?: string;
  resolveSelfAvatarPath?: (key: string) => string;
  chatWithDesktopPet?: ReturnType<typeof createDesktopPetChatRunner>;
};

export type PetBody = Fields & { patch?: Fields; config?: Fields; memories?: unknown[] };

export type PetRequest = {
  ctx: DesktopContext;
  req: Request;
  res: Response;
  url: URL;
  sendJson: Tools<PetBody>['sendJson'];
  readBody: Tools<PetBody>['readBody'];
  strictArt: boolean;
  petRuntime: DesktopContext['desktopPetRuntime'];
};
