import type { Duplex } from 'node:stream';
import type { Socket } from 'node:net';
export type Fields = Record<string, unknown>;
export type SocketLike = Duplex &
  Partial<Pick<Socket, 'remoteAddress' | 'setNoDelay' | 'setKeepAlive'>>;
export type Timer = NodeJS.Timeout;
export type Reply = Fields & {
  retcode?: number;
  status?: string;
  wording?: string;
  msg?: string;
  message?: string;
  data?: unknown;
};
export type ApiOptions = Fields & { fetchImpl?: typeof fetch };
export type RequestError = Error & {
  status?: number;
  retcode?: number;
  code?: string;
  statusCode?: number;
  _notSentOverWs?: boolean;
};
export type HttpResult = { ok: boolean; status: number; json: () => Promise<Reply> };
