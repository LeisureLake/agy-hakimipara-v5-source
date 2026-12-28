export type * from '../v5/wake-types.js';
import type { Retry } from '../v5/wake-types.js';
export type Runtime = ReturnType<typeof import('./wake-scheduler-runtime.js').createWakeSchedulerRuntime>;
export interface StartedWakeRuntime {
  schedulerRuntime: Runtime;
  sendWakePromptV2(key: string, reason: string, scheduledAt?: number, retry?: Retry | null,
    prepTicket?: object | null, triggerSeqArg?: number): Promise<void>;
}
