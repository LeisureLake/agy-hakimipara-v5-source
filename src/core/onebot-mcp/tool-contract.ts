import { z } from 'zod';
import { publicToolFields } from './runtime-config-and-http.js';
import type { Fields } from './contracts.js';

export type Shape = Record<string, z.ZodType>;
export type Aliases = Record<string, string[]>;
type KeyResolver = (value: unknown) => string;

export function createAliasFolder(canonicalKey: KeyResolver, resolveBoundKey: KeyResolver) {
  function foldArgumentAliases(args: Fields, aliases: Aliases, required = new Set<string>()) {
    const next = { ...args };
    for (const [canonical, alternatives] of Object.entries(aliases)) {
      const supplied = [canonical, ...alternatives].filter((field) => args[field] !== undefined);
      if (!supplied.length) {
        if (required.has(canonical)) throw new Error(`缺少参数 ${canonical}（也可使用 ${alternatives.join('/')}）`);
        continue;
      }
      const comparable = (value: unknown) => (canonical === 'key' ? canonicalKey(value) || String(value) : JSON.stringify(value));
      if (supplied.some((field) => comparable(args[field]) !== comparable(args[supplied[0]!]))) {
        throw new Error(`参数 ${canonical} 与其别名 ${alternatives.join('/')} 冲突，请只传一种写法`);
      }
      // prettier-ignore
      next[canonical] =
        canonical === 'key' ? (resolveBoundKey(args[supplied[0]!]) || args[supplied[0]!]) : args[supplied[0]!];
      for (const field of alternatives) delete next[field];
    }
    return next;
  }
  return foldArgumentAliases;
}

// Public shape and canonical parsing must be compiled from the same declaration.
// Slim clients see a smaller schema but accepted aliases still go through strict parsing.
export function compileToolContract(
  name: string,
  schema: Shape,
  slim: boolean,
  aliases: Aliases,
  fold: ReturnType<typeof createAliasFolder>,
) {
  const { shape, required } = publicToolFields(name, schema, slim, aliases);
  const inputSchema = slim ? z.object(shape).passthrough() : z.object(shape).strict();
  const validator = slim ? z.object(schema).strict() : null;
  const toleratesExtraSessionKey = !Object.hasOwn(schema, 'key') && Object.hasOwn(schema, 'token');
  function decode(raw: Fields): Fields {
    const args = fold(raw, aliases, required);
    if (toleratesExtraSessionKey) delete args.key;
    if (!validator) return args;
    const parsed = validator.safeParse(args);
    if (parsed.success) return parsed.data;
    const message = parsed.error.issues.map(i => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ');
    throw new Error(message || '参数校验失败');
  }
  return { inputSchema, decode };
}
