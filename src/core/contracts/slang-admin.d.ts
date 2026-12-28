import type { Fields, ConfigFiles } from './http.js';
import type { Entry } from '../slang-learner.js';

interface Resettable {
  clear(): void;
}
export interface Context extends ConfigFiles<{ slang?: Fields }> {
  log(msg: string): void;
  slangEntries: Entry[];
  slangStoreWritable: boolean;
  saveSlangStore(): void;
  webSearchFn?: unknown;
  slangWindows: Map<string, unknown>;
  slangExtractionCooldowns: Resettable;
  slangSubmitTimes: Resettable;
  slangResearchingIds: Resettable;
  queueSlangTask(task: () => unknown): void;
  runSlangExtraction(key: string): unknown;
  runSlangResearch(candidates: Entry[]): unknown;
  invalidateSlangLearnerSession(): void;
}
