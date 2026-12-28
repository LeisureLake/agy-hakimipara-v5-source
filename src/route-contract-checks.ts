// Build-time composition checks. No application module imports this file.
// Only this outer layer sees both the producers and the endpoint contracts.
import type { createBurstAndV2Sender } from './core/bridge/burst-and-v2-sender.js';
import type { ConsoleDependencies } from './core/bridge/console-server-runtime.js';
import type { createMediaPipeline } from './core/bridge/media-pipeline.js';
import type { createStickerCollectAndNotesRuntime } from './core/bridge/sticker-collect-and-notes.js';
import type { createStickerLibraryRuntime } from './core/bridge/sticker-library-runtime.js';
import type { createMediaAndVoiceActions } from './core/bridge/v2-media-and-voice-actions.js';
import type { createVoiceAndMusicRuntime } from './core/bridge/voice-and-music-runtime.js';
import type { Context as Admin } from './core/contracts/console-admin-contracts.js';
import type { MediaOperations } from './core/contracts/media-operations.js';
import type { CoreContext } from './core/contracts/social-v2-core-contracts.js';
import type { createConsoleAdminTransportsAndRolesRoutes } from './core/routes/console-admin-transports-and-roles.js';
import type { createBridgeRouter } from './core/routes/index.js';
import type { createSlangAdminRoutes } from './core/routes/slang-admin-routes.js';
import type { createSoulMarketRoutes } from './core/routes/soul-market-routes.js';

type Satisfies<Expected, Actual extends Expected> = Actual;
// Method syntax normally permits narrower parameter types. Rebuild those
// signatures as function properties so strictFunctionTypes applies as well.
type StrictMethods<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : T[K];
};
type MediaProviders = ReturnType<typeof createMediaAndVoiceActions> &
  ReturnType<typeof createVoiceAndMusicRuntime> &
  ReturnType<typeof createStickerLibraryRuntime> &
  ReturnType<typeof createStickerCollectAndNotesRuntime> &
  ReturnType<typeof createMediaPipeline>;
type Sender = Pick<CoreContext, 'computeGapsV2' | 'sendMessagesV2'>;

export type MediaCheck = Satisfies<StrictMethods<MediaOperations>, MediaProviders>;
export type SenderCheck = Satisfies<StrictMethods<Sender>, ReturnType<typeof createBurstAndV2Sender>>;
export type RouterCheck = Satisfies<ConsoleDependencies['createBridgeRouter'], typeof createBridgeRouter>;
export type AdminHandlersCheck = Satisfies<
  Pick<Admin, '_soulMarketHandler' | '_slangAdminHandler' | '_transportsAndRolesHandler'>,
  {
    _soulMarketHandler: ReturnType<typeof createSoulMarketRoutes>;
    _slangAdminHandler: ReturnType<typeof createSlangAdminRoutes>;
    _transportsAndRolesHandler: ReturnType<typeof createConsoleAdminTransportsAndRolesRoutes>;
  }
>;