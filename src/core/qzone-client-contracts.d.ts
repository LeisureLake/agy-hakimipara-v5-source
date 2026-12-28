import type { Data, Check } from './v5/qzone-content.js';

export type BrowseStatus = {
  paused?: boolean;
  uncertain?: boolean;
  reason?: string;
  error?: string | undefined;
  statusCode?: number;
};

export interface Action {
  action?: string;
  tid?: string;
  targetUin?: string;
  count?: number;
  targetUins?: string[];
  applyFilter?: boolean;
  content?: string;
  imagePaths?: string[];
  isAutonomous?: boolean;
  markAutoDate?: boolean;
  actorRole?: string;
  unikey?: string | undefined;
  curkey?: string | undefined;
  commentId?: string;
  replyUin?: string;
  feedContentPreview?: string;
}

export interface Options {
  rootDir?: string;
  codeRoot?: string;
  stateDir?: string;
  getConfig?: () => unknown;
  getBot?: () => {
    call: (method: string, params: { domain: string }, options: { timeoutMs: number }) => Promise<unknown>;
  } | null;
  getSelfUserId?: () => string;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
  hasKnownTokenFragment?: Check | null;
  rememberProtectedCredential?: ((value: string) => void) | null;
  getHistorySecrets?: () => (string | undefined)[];
  atomicWriteJson?: ((path: string, data: Data, options: { allowInPlace: boolean }) => void | boolean) | null;
  log?: (text: string) => void;
}
