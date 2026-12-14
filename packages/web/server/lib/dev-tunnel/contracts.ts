import type { Server, OutgoingHttpHeaders } from 'node:http';
import type { Server as TcpServer, Socket } from 'node:net';
import type { DevServerDiscoveryResult } from '../dev-servers/routes.js';
import type { RequestOriginChecker, createRequestSecurityRuntime } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';

export interface DevTunnelLogger {
  warn?: (message: string) => void;
}

export interface DevTunnelRuntimeOptions {
  server: Pick<Server, 'on' | 'off'>;
  discoverDevServers: () => Promise<DevServerDiscoveryResult | null | undefined>;
  uiAuthController?: Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'resolveAuthContext'> | null;
  isRequestOriginAllowed: RequestOriginChecker;
  rejectWebSocketUpgrade: ReturnType<typeof createRequestSecurityRuntime>['rejectWebSocketUpgrade'];
  logger?: DevTunnelLogger;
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
  headers?: OutgoingHttpHeaders;
  dial?: (target: string, headers: OutgoingHttpHeaders) => TunnelDial;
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
