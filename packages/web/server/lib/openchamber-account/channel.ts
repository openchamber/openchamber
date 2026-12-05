import { z } from 'zod';

import type { WebSocket } from '../shared/websocket-contracts.js';

export const ACCOUNT_CHANNEL_PATH = '/v1/account/channel';
export const ACCOUNT_CHANNEL_PROTOCOL = { channel: 'openchamber.channel', tokenPrefix: 'token.' } as const;
export const CHANNEL_PING_MS = 60_000;
export const CHANNEL_REVOKED_CLOSE = 4001;
const BACKOFF_BASE_MS = 1_000;
export const CHANNEL_BACKOFF_CAP_MS = 10 * 60_000;
const HEALTHY_OPEN_MS = 60_000;
export const CHANNEL_HANDSHAKE_MS = 15_000;
const SILENT_LIMIT_MS = CHANNEL_PING_MS * 2.5;
const UNAUTHORIZED_UPGRADE = /Unexpected server response: (401|403)\b/;

export const accountChannelProtocols = (token: string) => [ACCOUNT_CHANNEL_PROTOCOL.channel, `${ACCOUNT_CHANNEL_PROTOCOL.tokenPrefix}${token}`];

export const accountChannelUrl = (apiUrl: string) => {
  const url = new URL(ACCOUNT_CHANNEL_PATH, apiUrl);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  return url.toString();
};

const connectNoticeSchema = z.object({ t: z.literal('connect'), instanceId: z.string().min(1) });

export type ConnectNotice = z.infer<typeof connectNoticeSchema>;

export const parseConnectNotice = (text: string): ConnectNotice | null => {
  try {
    const parsed = connectNoticeSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export type ChannelTarget = { apiUrl: string; token: string };
export type ChannelSocket = Pick<WebSocket<Buffer>, 'on' | 'send' | 'close' | 'terminate'>;

export const createAccountChannel = ({ target, onConnect, openSocket, logger = console }: {
  target: () => ChannelTarget | null;
  onConnect: (notice: ConnectNotice) => void;
  openSocket: (url: string, protocols: string[]) => ChannelSocket;
  logger?: Pick<Console, 'warn'>;
}) => {
  let socket: ChannelSocket | null = null;
  let currentKey: string | null = null;
  let refusedKey: string | null = null;
  let failures = 0;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let handshakeTimer: ReturnType<typeof setTimeout> | null = null;

  const keyOf = (next: ChannelTarget) => `${next.apiUrl}\n${next.token}`;

  const clearTimers = () => {
    if (retryTimer) clearTimeout(retryTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (handshakeTimer) clearTimeout(handshakeTimer);
    retryTimer = null;
    pingTimer = null;
    handshakeTimer = null;
  };

  const drop = () => {
    clearTimers();
    const previous = socket;
    socket = null;
    if (!previous) return;
    try {
      previous.close(1000, 'done');
    } catch {
      previous.terminate();
    }
  };

  const scheduleRetry = () => {
    const delay = Math.min(CHANNEL_BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** failures);
    failures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      sync();
    }, delay);
    retryTimer.unref?.();
  };

  const connect = (next: ChannelTarget) => {
    const key = keyOf(next);
    const opened = openSocket(accountChannelUrl(next.apiUrl), accountChannelProtocols(next.token));
    socket = opened;
    let openedAt: number | null = null;
    let heardAt = Date.now();
    let refused = false;
    handshakeTimer = setTimeout(() => {
      handshakeTimer = null;
      if (socket === opened && openedAt === null) opened.terminate();
    }, CHANNEL_HANDSHAKE_MS);
    handshakeTimer.unref?.();
    opened.on('open', () => {
      if (socket !== opened) return;
      if (handshakeTimer) clearTimeout(handshakeTimer);
      handshakeTimer = null;
      openedAt = Date.now();
      heardAt = openedAt;
      pingTimer = setInterval(() => {
        if (socket !== opened) return;
        const latest = target();
        if (!latest || keyOf(latest) !== key) {
          sync();
          return;
        }
        if (Date.now() - heardAt > SILENT_LIMIT_MS) {
          logger.warn('[openchamber-account] the account channel stopped answering; reconnecting');
          opened.terminate();
          return;
        }
        opened.send('ping');
      }, CHANNEL_PING_MS);
      pingTimer.unref?.();
    });
    opened.on('message', (data, isBinary) => {
      if (socket !== opened) return;
      heardAt = Date.now();
      if (isBinary) return;
      const notice = parseConnectNotice(data.toString('utf8'));
      if (notice) onConnect(notice);
    });
    opened.on('error', (error) => {
      if (UNAUTHORIZED_UPGRADE.test(error.message)) refused = true;
    });
    opened.on('close', (code) => {
      if (socket !== opened) return;
      clearTimers();
      socket = null;
      if (refused || code === CHANNEL_REVOKED_CLOSE) {
        refusedKey = key;
        logger.warn(`[openchamber-account] the account channel refused this device (${refused ? 'unauthorized' : code}); waiting for a new sign-in`);
        return;
      }
      if (openedAt !== null && Date.now() - openedAt >= HEALTHY_OPEN_MS) failures = 0;
      scheduleRetry();
    });
  };

  const sync = () => {
    if (stopped) return;
    const next = target();
    const nextKey = next ? keyOf(next) : null;
    if (nextKey !== currentKey) {
      drop();
      currentKey = nextKey;
      failures = 0;
      if (refusedKey !== nextKey) refusedKey = null;
    }
    if (!next || refusedKey === nextKey || socket || retryTimer) return;
    connect(next);
  };

  return {
    sync,
    stop() {
      stopped = true;
      drop();
      currentKey = null;
    },
  };
};

export type AccountChannel = ReturnType<typeof createAccountChannel>;
