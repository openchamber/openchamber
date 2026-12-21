import { z } from 'zod';

import { parseJsonFileText, type JsonValue } from '../shared/json-values.js';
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

export const parseConnectNotice = (message: JsonValue): ConnectNotice | null => {
  const parsed = connectNoticeSchema.safeParse(message);
  return parsed.success ? parsed.data : null;
};

const hookNoticeSchema = z.object({ t: z.literal('hook'), instanceId: z.string().min(1) });

export const parseHookNotice = (message: JsonValue): z.infer<typeof hookNoticeSchema> | null => {
  const parsed = hookNoticeSchema.safeParse(message);
  return parsed.success ? parsed.data : null;
};

const parseJsonText = (text: string): { ok: true; value: JsonValue } | { ok: false } => {
  try {
    return { ok: true, value: parseJsonFileText(text) };
  } catch {
    return { ok: false };
  }
};

export type ChannelTarget = { apiUrl: string; token: string };
export type ChannelSocket = Pick<WebSocket<Buffer>, 'on' | 'send' | 'close' | 'terminate'>;
export type ChannelSubscriber = { onMessage: (message: JsonValue) => void; onOpen?: () => void };

type Channel = {
  target: ChannelTarget;
  subscribers: Set<ChannelSubscriber>;
  socket: ChannelSocket | null;
  open: boolean;
  failures: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  pingTimer: ReturnType<typeof setInterval> | null;
  handshakeTimer: ReturnType<typeof setTimeout> | null;
};

export const createAccountChannels = ({ openSocket, logger = console }: {
  openSocket: (url: string, protocols: string[]) => ChannelSocket;
  logger?: Pick<Console, 'warn'>;
}) => {
  const channels = new Map<string, Channel>();
  const refused = new Set<string>();
  let stopped = false;

  const keyOf = (target: ChannelTarget) => `${target.apiUrl}\n${target.token}`;

  const clearTimers = (channel: Channel) => {
    if (channel.retryTimer) clearTimeout(channel.retryTimer);
    if (channel.pingTimer) clearInterval(channel.pingTimer);
    if (channel.handshakeTimer) clearTimeout(channel.handshakeTimer);
    channel.retryTimer = null;
    channel.pingTimer = null;
    channel.handshakeTimer = null;
  };

  const close = (channel: Channel) => {
    clearTimers(channel);
    const previous = channel.socket;
    channel.socket = null;
    channel.open = false;
    if (!previous) return;
    try {
      previous.close(1000, 'done');
    } catch {
      previous.terminate();
    }
  };

  const notify = (channel: Channel, deliver: (subscriber: ChannelSubscriber) => void) => {
    for (const subscriber of [...channel.subscribers]) {
      try {
        deliver(subscriber);
      } catch (error) {
        logger.warn('[openchamber-account] an account channel listener failed:', error instanceof Error ? error.message : error);
      }
    }
  };

  const scheduleRetry = (key: string, channel: Channel) => {
    const delay = Math.min(CHANNEL_BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** channel.failures);
    channel.failures += 1;
    channel.retryTimer = setTimeout(() => {
      channel.retryTimer = null;
      if (channels.get(key) === channel) connect(key, channel);
    }, delay);
    channel.retryTimer.unref?.();
  };

  const connect = (key: string, channel: Channel) => {
    if (stopped || refused.has(key)) return;
    const opened = openSocket(accountChannelUrl(channel.target.apiUrl), accountChannelProtocols(channel.target.token));
    channel.socket = opened;
    let openedAt: number | null = null;
    let heardAt = Date.now();
    let unauthorized = false;
    channel.handshakeTimer = setTimeout(() => {
      channel.handshakeTimer = null;
      if (channel.socket === opened && openedAt === null) opened.terminate();
    }, CHANNEL_HANDSHAKE_MS);
    channel.handshakeTimer.unref?.();
    opened.on('open', () => {
      if (channel.socket !== opened) return;
      if (channel.handshakeTimer) clearTimeout(channel.handshakeTimer);
      channel.handshakeTimer = null;
      openedAt = Date.now();
      heardAt = openedAt;
      channel.open = true;
      channel.pingTimer = setInterval(() => {
        if (channel.socket !== opened) return;
        if (Date.now() - heardAt > SILENT_LIMIT_MS) {
          logger.warn('[openchamber-account] the account channel stopped answering; reconnecting');
          opened.terminate();
          return;
        }
        opened.send('ping');
      }, CHANNEL_PING_MS);
      channel.pingTimer.unref?.();
      notify(channel, (subscriber) => subscriber.onOpen?.());
    });
    opened.on('message', (data, isBinary) => {
      if (channel.socket !== opened) return;
      heardAt = Date.now();
      if (isBinary) return;
      const parsed = parseJsonText(data.toString('utf8'));
      if (parsed.ok) notify(channel, (subscriber) => subscriber.onMessage(parsed.value));
    });
    opened.on('error', (error) => {
      if (UNAUTHORIZED_UPGRADE.test(error.message)) unauthorized = true;
    });
    opened.on('close', (code) => {
      if (channel.socket !== opened) return;
      clearTimers(channel);
      channel.socket = null;
      channel.open = false;
      if (unauthorized || code === CHANNEL_REVOKED_CLOSE) {
        refused.add(key);
        logger.warn(`[openchamber-account] the account channel refused this device (${unauthorized ? 'unauthorized' : code}); waiting for a new sign-in`);
        return;
      }
      if (openedAt !== null && Date.now() - openedAt >= HEALTHY_OPEN_MS) channel.failures = 0;
      scheduleRetry(key, channel);
    });
  };

  return {
    subscribe(target: ChannelTarget, subscriber: ChannelSubscriber) {
      const key = keyOf(target);
      const listener = { ...subscriber };
      let channel = channels.get(key);
      if (!channel) {
        channel = { target: { ...target }, subscribers: new Set(), socket: null, open: false, failures: 0, retryTimer: null, pingTimer: null, handshakeTimer: null };
        channels.set(key, channel);
        channel.subscribers.add(listener);
        connect(key, channel);
      } else {
        channel.subscribers.add(listener);
        if (channel.open) {
          const joined = channel;
          queueMicrotask(() => {
            if (joined.open && joined.subscribers.has(listener)) listener.onOpen?.();
          });
        }
      }
      const owned = channel;
      return () => {
        if (!owned.subscribers.delete(listener) || owned.subscribers.size > 0) return;
        close(owned);
        if (channels.get(key) === owned) channels.delete(key);
      };
    },
    stop() {
      stopped = true;
      for (const channel of channels.values()) close(channel);
      channels.clear();
    },
  };
};

export type AccountChannels = ReturnType<typeof createAccountChannels>;
