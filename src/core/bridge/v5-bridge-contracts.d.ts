import type { ConsoleDependencies } from './v5-console-contracts.js';
import type { Contacts } from './v5-contacts-contracts.js';
import type { Live, createSocialV2Persistence } from './social-v2-persistence.js';
import type { createPromptAuditStore } from '../prompt-audit.js';
import type { OneBotClient } from '../onebot-client.js';
import type { AgyApiClient } from '../agy-client.js';
import type { createSharedMemoryStore } from '../shared-memory.js';
import type { createBotPermissionsManager } from '../bot-permissions.js';
import type { createSqliteMemoryEngine } from '../memory-sqlite.js';
import type { resolveCachedGroupCard } from '../memory/linked-groups.js';
import type { createMusicClient } from '../music-client.js';
import type { createRuntimeDb } from '../runtime-db.js';
import type { createSlowWorkerPool } from '../slow-worker-pool.js';
import type { createMediaPipeline } from './media-pipeline.js';
import type { createReminderStore } from '../reminders.js';
import type { attachOneBotEventDispatch } from '../events/onebot-dispatch.js';
import type { createExtensionManager } from '../extensions-loader.js';
import type { createExtensionMarket } from '../extension-market.js';
import type { createStickerVectorIndex } from '../sticker-vector-index.js';
import type { createDesktopPetRuntime } from '../desktop-pet.js';
import type { createIdentityResolver } from '../identity-links.js';
import type { createRefImageStore } from '../ref-image-lib.js';
import type { createRoleAndPresetFileManager } from './role-preset-files.js';
import type { createBootstrapFsAndLockManager, startBridgeTransportLaunchers } from './bootstrap-fs-and-lock.js';
import type { createConfigAndTokenGuard } from './config-and-token-guard.js';
import type { createStickerLibraryRuntime } from './sticker-library-runtime.js';
import type { createVoiceAndMusicRuntime } from './voice-and-music-runtime.js';
import type { createMediaAndVoiceActions } from './v2-media-and-voice-actions.js';
import type { createStickerCollectAndNotesRuntime } from './sticker-collect-and-notes.js';
import type { createSlangRuntime } from './slang-runtime.js';
import type { createDeliveryCursorManager } from './delivery-cursors.js';
import type { createCompanionAndSlowRuntime } from './companion-and-slow-runtime.js';
import type { createBiliPollRuntime } from './bili-poll-runtime.js';
import type { createBiliAndReminderRuntime } from './bili-and-reminder-scheduler.js';
import type { createTokenAndModeLifecycle } from './token-and-mode-lifecycle.js';
import type { createContactsAndSessionRunner } from './contacts-and-session-runner.js';
import type { createSendChainAndPromptQueue } from './qq-send-chain-and-prompt-queue.js';
import type { createBurstAndV2Sender } from './burst-and-v2-sender.js';
import type { createWakeAndRoleHelpers } from './social-v2-wake-and-role-helpers.js';
import type { createOwnerProactiveScheduler } from './owner-proactive-scheduler.js';
import type { createSocialV1Engine } from './social-v1-engine.js';
import type { createGroupMemberAndReplyResolver } from './group-member-reply-resolver.js';
import type { createSnapshotAndNoticesRuntime } from './social-v2-snapshot-and-notices.js';
import type { createAuditAndToolLogManager } from './audit-and-tool-log.js';
import type { createWakePromptAndScheduler } from './wake-prompt-and-scheduler.js';
import type { createIncomingCommandAndChatHandler } from './incoming-command-and-chat-handler.js';
import type { createAdminModelCommandHandler } from '../admin-model-command.js';
import type { createMuxAndNoticeRuntime } from './mux-and-notice-runtime.js';
import type { createSessionRegistry } from './session-registry.js';
import type { createBiliRoamCoverRuntime, createSemanticAndRolloverRuntime } from './aux-runtime-wiring.js';
import type {
  createBridgeStability,
  createAgySessionResolvers,
  createWhaleWeChatBridgeInstance,
  launchBridgeConsoleServer,
  createGracefulShutdownController,
  createModelCatalogAndWakeGuards,
} from './lifecycle-and-whale-wiring.js';
import type { createOwnerContext } from '../owner-context.js';

export type Inputs<T extends (...args: never[]) => unknown> = NonNullable<Parameters<T>[0]>;
export type Bootstrap = Parameters<typeof createBootstrapFsAndLockManager>[0];
export type Extension = NonNullable<Parameters<typeof createExtensionManager>[0]>;
export type Card = NonNullable<Parameters<typeof resolveCachedGroupCard>[0]>;
export type BridgeState = ReturnType<Bootstrap['getState']> & { contacts?: { friends?: Contacts['friends'] } };
type Ports =
  | ConsoleDependencies
  | NonNullable<
      Parameters<
        | typeof launchBridgeConsoleServer
        | typeof createBootstrapFsAndLockManager
        | typeof createRoleAndPresetFileManager
        | typeof createConfigAndTokenGuard
        | typeof createRefImageStore
        | typeof createAgySessionResolvers
        | typeof createExtensionManager
        | typeof createExtensionMarket
        | typeof createMediaPipeline
        | typeof createSharedMemoryStore
        | typeof createIdentityResolver
        | typeof createOwnerContext
        | typeof createMusicClient
        | typeof createReminderStore
        | typeof createBotPermissionsManager
        | typeof createSessionRegistry
        | typeof createPromptAuditStore
        | typeof createSqliteMemoryEngine
        | typeof createBridgeStability
        | typeof createRuntimeDb
        | typeof createSlowWorkerPool
        | typeof createSemanticAndRolloverRuntime
        | typeof createCompanionAndSlowRuntime
        | typeof createDeliveryCursorManager
        | typeof createTokenAndModeLifecycle
        | typeof createSendChainAndPromptQueue
        | typeof createBiliRoamCoverRuntime
        | typeof createBurstAndV2Sender
        | typeof createStickerLibraryRuntime
        | typeof createVoiceAndMusicRuntime
        | typeof createMediaAndVoiceActions
        | typeof createStickerCollectAndNotesRuntime
        | typeof createSlangRuntime
        | typeof createWakeAndRoleHelpers
        | typeof createModelCatalogAndWakeGuards
        | typeof createDesktopPetRuntime
        | typeof createOwnerProactiveScheduler
        | typeof createSocialV2Persistence
        | typeof createSocialV1Engine
        | typeof createGroupMemberAndReplyResolver
        | typeof createSnapshotAndNoticesRuntime
        | typeof createAuditAndToolLogManager
        | typeof createStickerVectorIndex
        | typeof createWakePromptAndScheduler
        | typeof createBiliPollRuntime
        | typeof createBiliAndReminderRuntime
        | typeof createContactsAndSessionRunner
        | typeof createWhaleWeChatBridgeInstance
        | typeof createAdminModelCommandHandler
        | typeof createIncomingCommandAndChatHandler
        | typeof createMuxAndNoticeRuntime
        | typeof createGracefulShutdownController
      >[0]
    >;
type ConfigOf<T> = T extends { getCfg?(): infer C }
  ? Exclude<C, undefined | null>
  : T extends { cfg: infer C }
    ? Exclude<C, undefined | null>
    : never;
type Intersect<U> = (U extends unknown ? (v: U) => void : never) extends (v: infer I) => void ? I : never;
export type RuntimeConfig = Inputs<typeof startBridgeTransportLaunchers>['cfg'] &
  ReturnType<Inputs<typeof createMuxAndNoticeRuntime>['getCfg']> &
  Inputs<typeof createWakePromptAndScheduler>['cfg'] &
  ReturnType<NonNullable<Extension['getCfg']>> &
  ReturnType<ReturnType<typeof createConfigAndTokenGuard>['loadConfig']> &
  Intersect<ConfigOf<Ports>> & {
    extensions?: {
      market?: Parameters<
        NonNullable<Parameters<typeof createExtensionMarket>[0]['saveMarketConfig']>
      >[0];
    };
    allow: { private: (string | number)[]; groups: (number | string)[] };
    agy: Record<string, unknown>;
  };

type SessionOf<T> = T extends { getSocialV2State(key: string): infer C } ? NonNullable<C> : never;
export type RuntimeConversation = Parameters<
  Inputs<typeof createIncomingCommandAndChatHandler>['evaluateWakeTriggerV2']
>[1] &
  Live &
  Intersect<SessionOf<Ports>> &
  Parameters<ReturnType<typeof createSnapshotAndNoticesRuntime>['readThroughSeqV2']>[0];

// Consumers describe only the operations they call. At startup all modules share the same live instances.
type Service<T, K extends PropertyKey> = T extends unknown
  ? K extends keyof T
    ? NonNullable<T[K]>
    : never
  : never;
export type Resource<K extends PropertyKey> = Intersect<Service<Ports, K>>;
type Reader<T> = T extends (...args: never[]) => infer R ? NonNullable<R> : never;
type FromReader<K extends PropertyKey> = Intersect<Reader<Service<Ports, K>>>;
export type BridgeBot = Parameters<typeof attachOneBotEventDispatch>[0] &
  Parameters<ReturnType<typeof createContactsAndSessionRunner>['attachWechatBotDispatch']>[0] &
  OneBotClient &
  FromReader<'getBot' | 'getWechatBot' | 'getBotForKey'>;
export type BridgeApi = AgyApiClient & FromReader<'getApi'> & Resource<'api'>;

export type Whale = NonNullable<
  ConsoleDependencies['whaleWechatAdapter']
> &
  ReturnType<typeof createWhaleWeChatBridgeInstance> &
  FromReader<'getWhaleWechatAdapter'> &
  Inputs<typeof startBridgeTransportLaunchers>['whaleWechatAdapter'];

// Narrow domain modules expose subsets of the same provider. Require every linked operation to exist on the producer.
export type Provider<F extends (...args: never[]) => object, K extends keyof ReturnType<F>> = ReturnType<F> & {
  [P in K]: Resource<P>;
};

// Each wiring module declares the services it publishes from its own factory signatures.
export interface BridgeServices {}
