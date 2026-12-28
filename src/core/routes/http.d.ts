import type { IncomingMessage, ServerResponse } from 'node:http';
export type Request = IncomingMessage;
export type Response = ServerResponse;
export type Fields = Record<string, unknown>;
export type Send = (result: Fields, status?: number, options?: { safeError?: boolean }) => void;
export interface Tools<T extends Fields = Fields> {
  readBody(options?: { maxBytes: number }): Promise<T>;
  sendJson: Send;
}
export interface ConfigFiles<C> {
  ROOT: string;
  cfg: C;
  readConfigObject(path: string): C;
  atomicWriteJson(path: string, config: C): void;
  log?: (msg: string) => void;
}
