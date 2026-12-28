declare module '*/qq-cat-runtime/guard-hook.mjs' {
  export function decide(payload: Record<string, unknown>): {
    decision: 'allow' | 'deny' | 'ask';
    reason?: string;
  };
}
