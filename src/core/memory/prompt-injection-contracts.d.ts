import type { appendLinkedGroupInjections } from './linked-groups.js';
import type {
  createIdentityLinkHelpers,
  buildClusterWhereSql as clusterSql,
} from './sqlite-identity-and-epochs.js';
import type { createRecallScope } from './recall-scope.js';
import type { createSelfPromisesAndHistoryMethods } from './self-promises-and-history.js';
import type { createRoleBondDiaryMethods } from './role-bond-diary.js';
import type { createRecallTraces } from './recall-traces.js';
import type { createLexicalRecall } from './lexical-recall.js';
import type { createRecentInjectionTracker } from '../cat-memory-v20.js';

export type Id = string | number;

type Linked = Parameters<typeof appendLinkedGroupInjections>[1];

type Trace = Parameters<typeof createRecallTraces>[0];

type Recall = ReturnType<typeof createLexicalRecall>['recall'];

export type Search = NonNullable<Parameters<Recall>[0]>;

type Fact = ReturnType<Recall>[number] & {
  created_at: number;
  updated_at: number;
  visibility: string;
  quote: string;
  hooks: string;
};

export type Profile = {
  user_id: string;
  nickname: string;
  summary: string;
  relation: string;
  dm_nickname: string;
  dm_relation: string;
  dm_summary: string;
  aliases_json: string;
  tags_json: string;
  jokes_json: string;
  emotion_imprint_json: string;
  milestones_json: string;
  affinity: number;
  trust: number;
  intimacy: number;
  affinity_locked: boolean | number;
  streak_days: number;
  first_met_at: number;
};

type ProfileDb = {
  prepareCached<T = Profile>(sql: string): { all(...args: Id[]): T[]; get(...args: Id[]): T | undefined };
};

export type Ports = Pick<
  Linked,
  | 'peerInjectionCooldown'
  | 'expandQqCompatibleScopes'
  | 'resolveWechatUid'
  | 'getIdentityLinks'
  | 'lookupFriendRemark'
  | 'lookupGroupCard'
> &
  Partial<Pick<ReturnType<typeof createIdentityLinkHelpers>, 'createIdentitySnapshot'>> &
  Pick<ReturnType<typeof createIdentityLinkHelpers>, 'findIdentityLink' | 'getIdentityCluster'> &
  Pick<ReturnType<typeof createRecallScope>, 'buildOwnerInteropPlan'> &
  Pick<
    ReturnType<typeof createSelfPromisesAndHistoryMethods>,
    'listSelfFacts' | 'listPromises' | 'listUpcomingSpecialDays'
  > &
  Pick<ReturnType<typeof createRoleBondDiaryMethods>, 'buildRoleBondPromptLines'> & {
    db: ProfileDb & Linked['db'] & Trace['db'];
    isClosed?(): boolean;
    getAffectionConfig(): { enabled: boolean; injectPromptStyle: boolean };
    getQuerySlangFn?(): NonNullable<Linked['querySlangFn']> | null;
    resolveOwnerQq(): string;
    resolveFirstOwnerAt(uid: string): number;
    buildClusterWhereSql: typeof clusterSql;
    prepareRecallStmt(sql: string): { all(...args: Id[]): Fact[] };
    recall(opts: Search): Fact[];
    trackingScope(scope: string): string;
    recentInjectionTracker: ReturnType<typeof createRecentInjectionTracker>;
    profileHints: Map<string, string>;
    metrics: Trace['metrics'] & { suppressed: number; delivered: number; quoted: number };
  };

export type ProfileServices = Pick<Ports, 'db' | 'resolveOwnerQq' | 'profileHints' | 'resolveFirstOwnerAt'> & {
  renderProfileHint(profile: Profile, isPrivate: boolean, uid: string): string;
};

type SpeakerLink = Pick<NonNullable<ReturnType<Ports['findIdentityLink']>>, 'qq' | 'wechat' | 'label'>;
export interface ProfileSpeaker {
  isDesktopPet: boolean;
  isWechatScope: boolean;
  isPrivate: boolean;
  gm: RegExpExecArray | null;
  cleanSpeaker: string;
  wcFlag: number;
  resolvedOwnerUid: string;
  speakerLink: SpeakerLink | null;
  lookup(uid: string, isWechat: boolean): SpeakerLink | null;
  speakerId: Id;
  sc: string;
  affCfg: ReturnType<Ports['getAffectionConfig']>;
  nowMs: number;
}
