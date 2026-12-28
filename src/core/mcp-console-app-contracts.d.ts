import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export interface ProxyRequest {
  reqPath: string;
  method?: string | undefined;
  rawBody?: string | undefined;
}

export interface ConsoleStatus {
  onebot?: { connected?: boolean };
  bilibili?: { loggedIn?: boolean };
  agy?: { backend?: string };
  mode?: string;
  role?: string;
}

export type ProxyResponse = { ok: boolean; status: number; json: unknown };

export interface RuntimeConfig {
  consoleToken?: string;
  consolePort?: number;
}

export type ConsoleServices = {
  withTrackedRpc: <Args extends unknown[], Result>(
    fn: (...args: Args) => Promise<Result>,
  ) => (...args: Args) => Promise<Result>;
  buildLatestMcpConsoleHtml: () => Promise<string>;
  forwardToLocalBridgeLatest: (opts: ProxyRequest) => Promise<ProxyResponse>;
  guardMcpProxyToolPayload: (res: ProxyResponse, maxBytes?: number) => CallToolResult;
  openExternalBrowserConsole: (options?: {
    clientHandlesOpen?: boolean;
  }) => Promise<{ ok?: boolean; port?: number; url?: string; openedByServer: boolean }>;
};
