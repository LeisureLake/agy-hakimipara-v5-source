import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { selectRoleText } from '../core/role-card.js';
import { parsePlatformKey } from '../core/platform-key.js';
export function loadRoles(root: string) {
  const stateFile = join(root, 'state', 'current-role.json');
  const state: { mode?: string; role?: unknown; overrides?: Record<string, unknown> } = existsSync(
    stateFile,
  )
    ? JSON.parse(readFileSync(stateFile, 'utf8').replace(/^\uFEFF/, ''))
    : { role: '双子星猫' };
  if (state.mode === 'silent') throw Error('角色处于静默状态，未启用简洁模式');
  const cache = new Map<string, string>();
  function card(raw: unknown) {
    if (typeof raw !== 'string') return '';
    const name = raw.trim();
    if (!name || /[\\/:]/.test(name)) return '';
    const file = join(root, 'roles', name + '.md');
    if (!cache.has(name) && existsSync(file))
      cache.set(
        name,
        selectRoleText(readFileSync(file, 'utf8'), 'v2', { charName: name, userName: '群友' }),
      );
    return cache.get(name) ?? '';
  }
  const overrides = new Map<string, unknown>();
  for (const [key, value] of Object.entries(state.overrides ?? {})) {
    const parsed = parsePlatformKey(key);
    if (!parsed || parsed.platform === 'wechat') continue;
    if (parsed.explicit || !overrides.has(parsed.bareKey)) overrides.set(parsed.bareKey, value);
  }
  const fallback = card(state.role);
  return (kind: 'group' | 'private', id: string) => card(overrides.get(kind + ':' + id)) || fallback;
}
