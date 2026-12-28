export type Peer = { host: string; port: number };

export type ProxyOptions = {
  proxyUrls?: string[] | null;
  detectProxy?: (opts?: { force?: boolean }) => { proxyUrl: string } | null;
  env?: NodeJS.ProcessEnv;
  forceRefresh?: boolean;
};
