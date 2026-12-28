import { fromHost, HostClient, validateHostEndpoint, type PetClient } from './host-client.mjs';

type Source = ConstructorParameters<typeof HostClient>[0];
type Transport = ConstructorParameters<typeof HostClient>[1];
type Provider = Extract<Source, () => Promise<unknown>>;
type Options = {
  env?: NodeJS.ProcessEnv;
  host?: PetClient;
  discoverFn?: Provider;
  transport?: Transport;
};

// Keep the legacy symbol without consulting the daemon directory or process list.
export async function discoverFromHub(
  source: Provider | string,
  _pids?: unknown,
  _transport?: Transport,
) {
  if (typeof source !== 'function') return null;
  return validateHostEndpoint(await source());
}
export class LanguageServer implements PetClient {
  readonly #client: PetClient | null;
  constructor({ env = process.env, host, discoverFn, transport }: Options = {}) {
    this.#client =
      host ?? (discoverFn ? new HostClient(discoverFn, transport) : fromHost(env, transport));
  }
  call(
    method: 'RetrieveUserQuotaSummary',
  ): Promise<Parameters<typeof import('./quota.mjs').parseQuota>[0]>;
  call(...args: Parameters<PetClient['call']>): ReturnType<PetClient['call']>;
  async call(...args: Parameters<PetClient['call']>): Promise<unknown> {
    if (!this.#client)
      throw Object.assign(new Error('桌宠离线，请由已连接的宿主启动。'), {
        code: 'client_ls_host_unavailable',
      });
    return this.#client.call(...args);
  }
}
