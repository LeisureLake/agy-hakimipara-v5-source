import type http from 'node:http';
import type { createConfirmedGroupMessageRegistry } from '../onebot/group-send-recovery.js';
import type { SocketFrames as Rfc6455Connection } from './onebot-frames.js';
import type { OneBotActions } from './onebot-actions.js';
import type { ApiOptions, Fields, Reply, HttpResult, RequestError, Timer } from './onebot-wire.js';
export type { Rfc6455Connection };
export type { ApiOptions, Fields, Reply, RequestError, Timer };

export type Peer = {
  loginQuery?: {promise: Promise<Reply>; expiresAt: number};
  peerId: string;
  role: string;
  conn: Rfc6455Connection;
  selfId: string;
  verifiedSelfId: string;
  pathname?: string;
  remoteAddress?: string;
};
export type Pending = {
  peerId: string;
  timer: Timer;
  resolve: (response: Reply) => void;
  reject: (err: unknown) => void;
};
export type Handler = (event: Fields) => unknown;
export type Middleware = (event: Fields, next: () => Promise<void>) => unknown;

export interface ClientPort extends OneBotActions {
  readonly transportPolicy: {
    WS_CONGESTION_BYPASS_BYTES: number;
    HYBRID_FAST_HTTP_ACTIONS: Set<string>;
    SAFE_HTTP_FALLBACK_READ_ACTIONS: Set<string>;
  };
  allowUnauthenticatedRemoteReverseWs?: boolean;
  selfId?: string;
  _earlyGroupSends?: ReturnType<typeof createConfirmedGroupMessageRegistry>;
  _groupSendRegistry?: ReturnType<typeof createConfirmedGroupMessageRegistry>;
  groupSendRecovery?: Fields;
  preset: string;
  mode: string;
  url: string;
  httpUrl: string;
  reversePath: string;
  accessToken: string;
  httpAccessToken: string;
  tokenInQuery: boolean;
  requestTimeoutMs: number;
  reconnect: boolean;
  strictReversePath: boolean;
  lastError: string | null;
  _echoSeq: number;
  _peerSeq: number;
  _connectionEpoch: number;
  _httpEpoch: number;
  _pending: Map<string, Pending>;
  _middlewares: Middleware[];
  _forwardConn: Rfc6455Connection | null;
  _forwardPeer: Peer | null;
  _connectPromise: Promise<void> | null;
  _reconnectTimer: Timer | null;
  _reconnectAttempts: number;
  _closedByUser: boolean;
  _reverseClients: Set<Peer>;
  _pingTimer: Timer | null;
  peerImplementation: Fields | null;
  selfInfo: Fields | null;
  activeTransportSummary: { mode: string; connected: boolean; endpoint: string; clients: number; roles: string[]; httpUrl?: never; } | { mode: string; connected: boolean; endpoint: string; httpUrl: string | null; clients?: never; roles?: never; };
  postOneBotJson: (targetUrl: string, bodyStr: string, headers: http.OutgoingHttpHeaders, timeoutMs: number, { requestFn }?: { requestFn?: typeof http.request | null; }) => Promise<HttpResult>;
  isConnected: boolean;
  connect: () => Promise<void>;
  close: (code?: number, reason?: string) => void;
  _rejectAllPending: (err: RequestError, reasonCode?: string) => void;
  _scheduleReconnect: () => void;
  _getActiveActionPeer: () => Peer | null | undefined;
  _getPeerByConn: (conn: Rfc6455Connection) => Peer | null;
  _pickActionSocket: () => Rfc6455Connection | null;
  isEventPeerMatched: (sourcePeer: Peer | null, event?: Fields | null) => boolean;
  requestViaWs: (conn: Rfc6455Connection, action: string, params?: Fields, options?: ApiOptions) => Promise<Reply>;
  requestViaHttp: (action: string, params?: Fields, options?: ApiOptions) => Promise<Reply>;
  request: (action: string, params?: Fields, options?: ApiOptions) => Promise<Reply>;
  _emitError: (err: unknown) => void;
  _handleIncomingRaw: (raw: string | Buffer, connEpoch?: number, sourcePeer?: Peer | null) => void;
  _dispatchEvent: (event: Fields, connEpoch?: number, sourcePeer?: Peer | null) => Promise<void>;
}

export type DiscoveryClient = Pick<ClientPort,
  'mode' | 'isConnected' | 'on' | 'connect' | 'close' | 'getLoginInfo' | 'getVersionInfo' | 'getStatus' | 'requestViaHttp'
>;
