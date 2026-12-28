import { channel } from 'node:diagnostics_channel';

type Cleanup = () => void;
type Phase = 'timers' | 'workers' | 'storage';
const failures = channel('hakimi.fallback');

export function createResourceScope() {
  const stack: Record<Phase, Map<object, Cleanup>> = {
    timers: new Map(),
    workers: new Map(),
    storage: new Map(),
  };
  let stopped = false;
  let closed = false;

  function drain(phase: Phase) {
    const resources = stack[phase];
    for (const [resource, dispose] of [...resources].reverse()) {
      resources.delete(resource);
      try {
        dispose();
      } catch {
        failures.publish('bridge:cleanup:' + phase);
      }
    }
  }
  function stopTimers() {
    if (stopped) return;
    stopped = true;
    drain('timers');
  }
  function close() {
    if (closed) return;
    closed = true;
    stopTimers();
    drain('workers');
    drain('storage');
  }
  function register(phase: Phase, resource: object, dispose: Cleanup) {
    if (closed || (phase === 'timers' && stopped)) {
      dispose();
      throw Error('运行资源已停止，不能继续初始化');
    }
    stack[phase].set(resource, dispose);
  }
  return { register, stopTimers, close };
}

// Maintain the legacy shutdown callback while giving each resource its own entry.
let active: ReturnType<typeof createResourceScope> | undefined;
export function runtimeResources() {
  if (!active || globalThis.__runtimeDbClose !== active.close) {
    active = createResourceScope();
    globalThis.__runtimeDbClose = active.close;
  }
  return active;
}
export function stopRuntimeTimers() {
  if (active && globalThis.__runtimeDbClose === active.close) active.stopTimers();
}
