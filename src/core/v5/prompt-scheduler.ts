import type { Ports } from './qq-types.js';

export function createQueueControls(promptQueues: Ports['promptQueues']) {
  function drainPromptQueue(key: string, errorMsg: string) {
    const entry = promptQueues.get(key);
    if (!entry) return;
    for (const item of entry.queue.splice(0)) item.reject(new Error(errorMsg));
    entry.active?.abort(new Error(errorMsg));
    if (!entry.running && promptQueues.get(key) === entry) promptQueues.delete(key);
  }

  function drainAllPromptQueues(errorMsg: string) {
    for (const key of [...promptQueues.keys()]) drainPromptQueue(key, errorMsg);
  }

  return { drainPromptQueue, drainAllPromptQueues };
}
