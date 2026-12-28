import type { AgSession, AgJob, TurnHost } from '../agy/client-ls-and-external-turns.js';
import type { ChildProcess } from 'node:child_process';
import { spawn as nodeSpawn } from 'node:child_process';
type Fields = Record<string, unknown>;
export type CliResult = {
  conversation_id?: string;
  response?: string;
  status?: string;
  usage?: Fields;
  duration_seconds?: number;
  error?: { message?: string };
};
export interface WarmEntry {
  child: ChildProcess;
  busy: boolean;
  closed: boolean;
  idleTimer: NodeJS.Timeout | null;
  conversationId: string | null;
  stderrRing: string[];
  stdoutBuf: string;
  prevCumDuration: number;
  prevCumUsage: { input: number; output: number; thinking: number; cacheRead: number; total: number };
  lineListener: ((line: string) => void) | null;
  closeListener: ((code: number | null, error?: Error | null) => void) | null;
}
export interface CliHost extends TurnHost {
  binaryPath: string;
  botAgyHome: string;
  dataDir: string;
  backendMode: string;
  warmPoolEnabled: boolean;
  maxWarmProcesses: number;
  _spawn: typeof nodeSpawn;
  _warmPool: Map<string, WarmEntry>;
  _hasCustomExecFile: boolean;
  _modelsCache: { id: string }[] | null;
  _modelsProbed: boolean;
  _selectTurnBackend(model: string): Promise<string>;
  _closeWarmProcess(id: string, opts?: { forceKill?: boolean }): void;
  _getOrSpawnWarmProcess(id: string, opts: { turnModel: string; turnEffort: string; usedConversationId: string | null }): WarmEntry;
  _touchWarmIdleTimer(id: string, entry: WarmEntry): void;
  _killProcess(child: ChildProcess): void;
  _resolveMcpProfile(id: string): string;
  resolveKey?(id: string): string;
  _runTurnViaClientLs(session: AgSession, job: AgJob): Promise<void>;
  _runTurnWithSlot(session: AgSession, job: AgJob, retry: boolean): Promise<void>;
  recordPerformance?: ((clock: object, status: string) => void) | undefined;
  checkAndRotateIfNeeded(id: string): { rotated: boolean; reason?: string };
  fetchAvailableModels(opts: { force: boolean }): Promise<{ models: { id: string }[] }>;
}
