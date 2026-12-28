// Never send AbortSignal over IPC. Each executor owns its controller.
// A single sandbox hook gets a grace period before the host hard-kills it.
export async function runHookWithDeadline<T>(
  invoke: (signal: AbortSignal) => Promise<T> | T,
  ms: number,
  { cooperativeOnly = false } = {},
) {
  const controller = new AbortController();
  const { signal } = controller;
  if (!(ms > 0)) return invoke(signal);
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = Object.assign(new Error('hook timed out after ' + ms + 'ms'), {
        code: 'EPLUGIN_HOOK_TIMEOUT',
      });
      // Decide the result before calling plugin cleanup handlers.
      if (!cooperativeOnly) reject(error);
      controller.abort(error);
    }, ms);
  });
  try {
    const work = Promise.resolve().then(() => invoke(signal));
    const result = cooperativeOnly ? await work : await Promise.race([work, deadline]);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
