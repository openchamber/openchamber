import type { IncomingHttpHeaders } from 'node:http';
import net from 'node:net';

import { listenTunnel } from '../dev-tunnel/client.js';
import type { DevTunnelLogger, TunnelDial, TunnelListener } from '../dev-tunnel/contracts.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { DEV_TUNNEL_PATH } from '../upstreams/sockets.js';
import { BUN_OUTDATED, failureCode, failureMessage } from './errors.js';
import { refusalPage } from './shown-refusals.js';
import type { SocketTarget, UpstreamSocket } from './upstream-socket.js';

export const PREVIEW_HOSTNAME = 'openchamber-preview.localhost';
export const PREVIEW_IDLE_MS = 60_000;

const FORWARDING_HEADERS = new Set(['forwarded', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip']);

type Timer = ReturnType<typeof setTimeout>;

interface PreviewPeer {
  headers: IncomingHttpHeaders;
  socket?: { remoteAddress?: string | null | undefined } | undefined;
}

const isLoopbackAddress = (value: string | null | undefined) => {
  const address = (value ?? '').trim().toLowerCase();
  const unmapped = address.startsWith('::ffff:') && address.includes('.') ? address.slice(7) : address;
  return unmapped === '::1' || unmapped.startsWith('127.');
};

const hostnameOf = (value: string) => {
  try {
    return new URL(`http://${value}`).hostname;
  } catch {
    return null;
  }
};

const isLoopbackHostHeader = (value: string | undefined) => {
  const hostname = value ? hostnameOf(value) : null;
  if (hostname === null) return false;
  if (hostname === 'localhost' || hostname === '[::1]') return true;
  return net.isIPv4(hostname) && hostname.startsWith('127.');
};

const isForwarded = (headers: IncomingHttpHeaders) => Object.keys(headers).some((name) => {
  const header = name.toLowerCase();
  return FORWARDING_HEADERS.has(header) || header.startsWith('x-forwarded-');
});

interface HubComputerChecks {
  isLocalScope: (req: PreviewPeer) => boolean;
  isHubCaller: (req: PreviewPeer) => Promise<boolean>;
}

export const isOnHubComputer = async (req: PreviewPeer, { isLocalScope, isHubCaller }: HubComputerChecks) => (
  isLoopbackAddress(req.socket?.remoteAddress)
  && !hasRelayProvenance(req)
  && isLoopbackHostHeader(req.headers.host)
  && !isForwarded(req.headers)
  && isLocalScope(req)
  && !await isHubCaller(req)
);

interface PreviewListenersOptions {
  openSocket: (nodeId: string, target: Omit<SocketTarget, 'headers'>) => Promise<UpstreamSocket>;
  want: (nodeId: string) => void;
  idleMs?: number;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
  logger?: DevTunnelLogger;
}

const asError = <Failure,>(error: Failure) => (error instanceof Error ? error : new Error(String(error)));

export function createPreviewListeners({ openSocket, want, idleMs = PREVIEW_IDLE_MS, setTimer = setTimeout, clearTimer = clearTimeout, logger = console }: PreviewListenersOptions) {
  const entries = new Map<string, { opened: Promise<number>; close: () => void; renew: () => void }>();

  const dialMachine = (nodeId: string, port: number): TunnelDial => (events) => {
    let upstream: UpstreamSocket | null = null;
    let answer: ((request: Buffer) => void) | null = null;
    let closed = false;
    want(nodeId);
    openSocket(nodeId, { pathWithQuery: `${DEV_TUNNEL_PATH}?port=${port}`, protocols: [], sendOrigin: false }).then((socket) => {
      if (closed) {
        socket.close(1000, 'The browser closed the connection');
        return;
      }
      upstream = socket;
      socket.onMessage((message) => events.data(Buffer.isBuffer(message.data) ? message.data : Buffer.from(message.data)));
      socket.onClose(events.close);
      events.open();
    }, (error) => {
      if (failureCode(error) !== BUN_OUTDATED) {
        events.error(asError(error));
        return;
      }
      const message = failureMessage(error);
      logger.warn?.(`[nodes] preview of machine ${nodeId} failed: ${BUN_OUTDATED}: ${message}`);
      answer = (request) => {
        answer = () => undefined;
        const page = refusalPage(request, message);
        if (page) events.data(page);
        events.close();
      };
      events.open();
    });
    return {
      send: (chunk) => {
        if (!answer) return upstream?.send({ data: chunk, binary: true }) ?? null;
        answer(chunk);
        return null;
      },
      close: () => {
        if (closed) return;
        closed = true;
        upstream?.close(1000, 'The browser closed the connection');
      },
      pause: () => upstream?.pause(),
      resume: () => upstream?.resume(),
    };
  };

  const open = (nodeId: string, port: number) => {
    const key = `${nodeId}|${port}`;
    const existing = entries.get(key);
    if (existing) {
      existing.renew();
      return existing.opened;
    }

    let listener: TunnelListener | null = null;
    let idle: Timer | null = null;
    let connections = 0;
    let closed = false;
    const disarm = () => {
      if (idle !== null) clearTimer(idle);
      idle = null;
    };
    const close = () => {
      closed = true;
      disarm();
      if (entries.get(key)?.close === close) entries.delete(key);
      listener?.close();
    };
    const arm = () => {
      disarm();
      if (closed) return;
      idle = setTimer(close, idleMs);
      idle.unref?.();
    };

    const opened = listenTunnel({
      remotePort: port,
      dial: dialMachine(nodeId, port),
      logger,
      onConnection: () => {
        connections += 1;
        disarm();
      },
      onConnectionClosed: () => {
        connections -= 1;
        if (connections === 0) arm();
      },
    }).then((bound) => {
      listener = bound;
      if (closed) bound.close();
      else arm();
      return bound.localPort;
    });
    const renew = () => {
      if (listener !== null && connections === 0) arm();
    };
    entries.set(key, { opened, close, renew });
    opened.catch(() => { if (entries.get(key)?.close === close) entries.delete(key); });
    return opened;
  };

  const closeAll = () => {
    for (const entry of [...entries.values()]) entry.close();
  };

  return { open, closeAll };
}

export type PreviewListeners = ReturnType<typeof createPreviewListeners>;
