interface Scope {
  token?: string;
  dm?: unknown;
  users?: unknown;
  groups?: unknown;
  guilds?: unknown;
  ownerUser?: unknown;
  ownerQQ?: unknown;
}
type History<T> = { scope: string; rows: T[] };
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export function botHistoryStore<T = unknown>(
  dir: string,
  writeJson: (file: string, data: History<T>) => void,
) {
  const file = (key: string) => path.join(dir, key + '-chat-history.json');
  // A new account or narrower permissions must never surface older conversations.
  function scope({ token, dm, users, groups, guilds, ownerUser, ownerQQ }: Scope) {
    return createHash('sha256')
      .update(JSON.stringify([token, dm, users, groups, guilds, ownerUser, ownerQQ]))
      .digest('hex');
  }
  return {
    clear(key: string) {
      fs.rmSync(file(key), { force: true });
    },
    read(key: string, config: Scope): T[] {
      if (!fs.existsSync(file(key))) return [];
      const data: History<T> = JSON.parse(fs.readFileSync(file(key), 'utf8'));
      if (data.scope !== scope(config)) {
        this.clear(key);
        return [];
      }
      return data.rows;
    },
    write(key: string, config: Scope, rows: T[]) {
      writeJson(file(key), { scope: scope(config), rows });
    },
  };
}
