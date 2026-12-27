import { channelMessageSchema, type ChannelMessage } from '@openchamber/account-core';
import WebSocket from 'ws';

export type SyncChannelOptions = {
  url: string;
  token: () => Promise<string>;
  onMessage: (message: ChannelMessage) => void;
  onOpen?: () => void;
};

const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 60_000;

export const createSyncChannel = (options: SyncChannelOptions) => {
  let socket: WebSocket | null = null;
  let stopped = true;
  let delay = RECONNECT_MIN_MS;
  let reconnect: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (stopped || reconnect) return;
    reconnect = setTimeout(() => {
      reconnect = null;
      void connect();
    }, delay);
    delay = Math.min(RECONNECT_MAX_MS, delay * 2);
  };

  const connect = async () => {
    if (stopped) return;
    let token: string;
    try {
      token = await options.token();
    } catch {
      scheduleReconnect();
      return;
    }
    if (stopped) return;
    const current = new WebSocket(options.url, { headers: { authorization: `Bearer ${token}` } });
    socket = current;
    current.on('open', () => {
      delay = RECONNECT_MIN_MS;
      options.onOpen?.();
    });
    current.on('message', (data) => {
      try {
        const parsed = channelMessageSchema.safeParse(JSON.parse(data.toString()));
        if (parsed.success) options.onMessage(parsed.data);
      } catch {
        return;
      }
    });
    current.on('error', () => undefined);
    current.on('close', () => {
      if (socket === current) socket = null;
      scheduleReconnect();
    });
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      void connect();
    },
    stop() {
      stopped = true;
      if (reconnect) clearTimeout(reconnect);
      reconnect = null;
      socket?.close();
      socket = null;
    },
  };
};
