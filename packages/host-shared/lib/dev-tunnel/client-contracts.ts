import type { OutgoingHttpHeaders } from 'node:http';
import type { Server as TcpServer, Socket } from 'node:net';

export interface DevTunnelLogger {
  warn?: (message: string) => void;
}

export interface DevTunnelClientOptions {
  logger?: DevTunnelLogger;
  handshakeTimeoutMs?: number;
  maxPendingBytes?: number;
}

export interface DevTunnelTarget {
  baseUrl: string;
  port: number | string;
  upstream?: string;
}

export interface DevTunnelOpenOptions extends DevTunnelTarget {
  serverId?: string;
  headers?: OutgoingHttpHeaders;
}

export interface ConfirmedRequest {
  method: string;
  headers: OutgoingHttpHeaders;
  body: string;
  serverId: string;
  identitySignal: AbortSignal;
  signal: () => AbortSignal;
}

export interface DevTunnelInfo {
  localPort: number;
  remotePort: number;
  baseUrl: string;
  upstream: string;
}

export interface TunnelDialEvents {
  open: () => void;
  data: (chunk: Buffer) => void;
  error: (error: Error) => void;
  close: () => void;
}

export interface TunnelUpstream {
  send: (chunk: Buffer) => Promise<void> | null;
  close: () => void;
  pause: () => void;
  resume: () => void;
}

export type TunnelDial = (events: TunnelDialEvents) => TunnelUpstream;

export interface TunnelListenerOptions {
  remotePort: number;
  dial: TunnelDial;
  logger?: DevTunnelLogger;
  handshakeTimeoutMs?: number;
  maxPendingBytes?: number;
  maxQueuedBytes?: number;
  endGraceMs?: number;
  onConnection?: () => void;
  onConnectionClosed?: () => void;
}

export interface TunnelListener {
  server: TcpServer;
  sockets: Set<Socket>;
  localPort: number;
  close: () => void;
}

export interface DevTunnel extends DevTunnelInfo, TunnelListener {}

export interface DevTunnelOpenResult {
  localPort: number;
  reused: boolean;
}
