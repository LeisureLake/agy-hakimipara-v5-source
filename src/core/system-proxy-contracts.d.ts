import type tls from 'node:tls';
import type net from 'node:net';

export type PoolEntry = {
  tlsSocket: tls.TLSSocket;
  tunnelSocket: net.Socket;
  idleTimer: NodeJS.Timeout | null;
  onDead: (() => void) | null;
};
