import { writeJsonAsync } from './v5/atomic-json-writer.js';
type Entry = { getPassword(): string | null; setPassword(token: string): void; deleteCredential(): void };
type Config = Record<string, unknown> & { token?: string | null };
type Platform = Parameters<typeof settings>[0];
type Options = {
  readConfigObject(file: string): Config;
  atomicWriteJson(file: string, data: Config): void;
  botEntry?: (file: string) => Entry;
};
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { settings } from './chat-bots.js';

const require = createRequire(import.meta.url);
function systemEntry(file: string): Entry {
  // Load the native module only for installations that use a Bot Token.
  const { Entry } = require('@napi-rs/keyring');
  const id = createHash('sha256').update(path.resolve(file)).digest('hex');
  return new Entry('AGY-Hakimi-Bots', id, { linux: { store: 'secret-service' } });
}

export function botConfigStore({ readConfigObject, atomicWriteJson, botEntry = systemEntry }: Options) {
  type BotConfig = ReturnType<typeof settings>;
  function persist(file: string, config: BotConfig, previous: Config, online: boolean) {
    const { token, ...rest } = config;
    const disk = { ...rest, tokenStored: Boolean(token) };
    const commit = () => online ? writeJsonAsync(atomicWriteJson, file, disk) : atomicWriteJson(file, disk);
    if (!token && !previous.tokenStored && !previous.token) return commit();
    try {
      const entry = botEntry(file);
      const old = entry.getPassword();
      const changed = (old || '') !== token;
      function undo(): never {
        try {
          if (changed) {
            if (old) entry.setPassword(old);
            else entry.deleteCredential();
          }
        } finally {
          throw new Error('Bot 凭据保存失败，请检查系统凭据库和配置目录权限');
        }
      }
      try {
        if (changed) {
          if (token) entry.setPassword(token);
          else entry.deleteCredential();
          if ((entry.getPassword() || '') !== token) throw Error();
        }
        const result = commit();
        return result?.catch(undo);
      } catch {
        return undo();
      }
    } catch {
      throw Error('Bot 凭据保存失败，请检查系统凭据库和配置目录权限');
    }
  }
  function save(file: string, config: BotConfig) {
    const previous = fs.existsSync(file) ? readConfigObject(file) : {};
    persist(file, config, previous, false);
  }
  async function current(file: string): Promise<Config> {
    try {
      const data: unknown = JSON.parse((await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
      return data as Config;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw Error('Bot 配置读取失败，已拒绝覆盖');
    }
  }
  save.async = async (file: string, config: BotConfig) => {
    await persist(file, config, await current(file), true);
  };

  function read(raw: Config, file: string, platform: Platform, { replaceToken = false } = {}) {
    if (replaceToken) return {config: settings(platform, { ...raw, enabled: false, token: '' }), migrate: false};
    if (raw.tokenStored) {
      try {
        raw.token = botEntry(file).getPassword();
        if (!raw.token) throw Error();
      } catch {
        throw Error('无法读取 Bot 凭据，请解锁系统凭据库或重新填写 Token');
      }
    }
    const config = settings(platform, raw);
    return { config, migrate: Boolean(raw.token && !raw.tokenStored) };
  }
  function load(file: string, platform: Platform, options = { replaceToken: false }) {
    const raw = fs.existsSync(file) ? readConfigObject(file) : {};
    const {config, migrate} = read(raw, file, platform, options);
    if (migrate) save(file, config);
    return config;
  }
  load.async = async (...args: Parameters<typeof load>) => {
    const {config, migrate} = read(await current(args[0]), ...args);
    if (migrate) await save.async(args[0], config);
    return config;
  }
  return { load, save };
}
