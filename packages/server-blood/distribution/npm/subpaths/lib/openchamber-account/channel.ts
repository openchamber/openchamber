import { binding } from '../../native.js';
import { parseJsonFileText } from '../shared/json-values.js';
import type { ChannelSocket, ChannelSubscriber, ChannelTarget } from '../../../contracts/lib/openchamber-account/channel.js';

export const ACCOUNT_CHANNEL_PATH = '/v1/account/channel';
export const ACCOUNT_CHANNEL_PROTOCOL = { channel: 'openchamber.channel', tokenPrefix: 'token.' };
export const CHANNEL_HANDSHAKE_MS = 15_000;
export const CHANNEL_PING_MS = 60_000;
export const CHANNEL_BACKOFF_CAP_MS = 600_000;
export const CHANNEL_REVOKED_CLOSE = 4001;

const notice = binding<(input: unknown, kind: string) => { t: string; instanceId: string } | null>('core.notice');
export const parseConnectNotice = (input: unknown) => notice(input, 'connect');
export const parseHookNotice = (input: unknown) => notice(input, 'hook');
const retry = binding<(denied: boolean, code: number, elapsed: number, failures: number) =>
  { failures: number; delay: number } | null>('core.channelClose');

export function accountChannelUrl(base: string) {
  const url = new URL(ACCOUNT_CHANNEL_PATH, base);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  return url.href;
}

export function accountChannelProtocols(token: string) {
  return [ACCOUNT_CHANNEL_PROTOCOL.channel, ACCOUNT_CHANNEL_PROTOCOL.tokenPrefix + token];
}

interface Connection {
  subscribers: Set<ChannelSubscriber>;
  socket?: ChannelSocket;
  ready: boolean;
  failures: number;
  timer?: NodeJS.Timeout;
}

export function createAccountChannels({ openSocket, logger = console }: {
  openSocket(url: string, protocols: string[]): ChannelSocket;
  logger?: Pick<Console, 'warn'>;
}) {
  const connections = new Map<string, Connection>();
  const refused = new Set<string>();
  let stopped = false;
  function release(entry: Connection) {
    clearTimeout(entry.timer);
    const socket = entry.socket;
    entry.socket = undefined;
    entry.ready = false;
    return socket;
  }
  function dispose(entry: Connection) {
    const socket = release(entry);
    if (!socket) return;
    try { socket.close(1000, 'done'); } catch { socket.terminate(); }
  }
  function connect(key: string, entry: Connection, { apiUrl, token }: ChannelTarget) {
    if (stopped || refused.has(key)) return;
    const socket = openSocket(accountChannelUrl(apiUrl), accountChannelProtocols(token));
    entry.socket = socket;
    const current = () => entry.socket === socket;
    let opened: number | undefined;
    let heard = Date.now();
    let denied = false;
    function notify(deliver: (listener: ChannelSubscriber) => void) {
      for (const listener of [...entry.subscribers]) {
        try { deliver(listener); } catch (error) {
          logger.warn('[openchamber-account] an account channel listener failed:', error instanceof Error ? error.message : error);
        }
      }
    }
    entry.timer = setTimeout(() => {
      if (current() && !entry.ready) socket.terminate();
    }, CHANNEL_HANDSHAKE_MS);
    entry.timer.unref?.();
    socket.on('open', () => {
      if (!current()) return;
      clearTimeout(entry.timer);
      opened = heard = Date.now();
      entry.ready = true;
      entry.timer = setInterval(() => {
        if (!current()) return;
        if (Date.now() - heard <= CHANNEL_PING_MS * 2.5) return socket.send('ping');
        logger.warn('[openchamber-account] the account channel stopped answering; reconnecting');
        socket.terminate();
      }, CHANNEL_PING_MS);
      entry.timer.unref?.();
      notify(listener => listener.onOpen?.());
    });
    socket.on('message', (data, binary) => {
      if (!current()) return;
      heard = Date.now();
      if (binary) return;
      let value;
      try { value = parseJsonFileText(data.toString('utf8')); } catch { return; }
      notify(listener => listener.onMessage(value));
    });
    socket.on('error', error => {
      if (/Unexpected server response: (401|403)\b/.test(error.message)) denied = true;
    });
    socket.on('close', code => {
      if (!current()) return;
      release(entry);
      const next = retry(denied, code, opened === undefined ? 0 : Date.now() - opened, entry.failures);
      if (!next) {
        refused.add(key);
        logger.warn(`[openchamber-account] the account channel refused this device (${denied ? 'unauthorized' : code}); waiting for a new sign-in`);
        return;
      }
      entry.failures = next.failures;
      entry.timer = setTimeout(() => {
        if (connections.get(key) === entry) connect(key, entry, { apiUrl, token });
      }, next.delay);
      entry.timer.unref?.();
    });
  }
  return {
    subscribe(target: ChannelTarget, subscriber: ChannelSubscriber) {
      const key = `${target.apiUrl}\n${target.token}`;
      const existing = connections.get(key);
      const entry: Connection = existing ?? { subscribers: new Set(), ready: false, failures: 0 };
      const listener = { ...subscriber };
      entry.subscribers.add(listener);
      if (!existing) {
        connections.set(key, entry);
        connect(key, entry, target);
      } else if (entry.ready) {
        queueMicrotask(() => {
          if (entry.ready && entry.subscribers.has(listener)) listener.onOpen?.();
        });
      }
      return () => {
        if (!entry.subscribers.delete(listener) || entry.subscribers.size) return;
        dispose(entry);
        if (connections.get(key) === entry) connections.delete(key);
      };
    },
    stop() {
      stopped = true;
      connections.forEach(dispose);
      connections.clear();
    },
  };
}
