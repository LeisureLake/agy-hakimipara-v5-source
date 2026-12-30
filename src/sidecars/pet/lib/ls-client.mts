import { PetHostBinding, HostClient, validateHostEndpoint, type PetClient } from './host-client.mjs';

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
export class LanguageServer extends PetHostBinding {
  constructor({ env = process.env, host, discoverFn, transport }: Options = {}) {
    super(env, transport, host ?? (discoverFn ? new HostClient(discoverFn, transport) : undefined));
  }
}
