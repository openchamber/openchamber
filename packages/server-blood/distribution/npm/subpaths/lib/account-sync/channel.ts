import { WebSocket } from 'ws';
import { channelMessageSchema } from '@openchamber/account-core';
import type { SyncChannelOptions } from '../../../contracts/lib/account-sync/channel.js';

export function createSyncChannel(options: SyncChannelOptions) {
  let running = false;
  let delay = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket | undefined;
  function retry() {
    if (!running || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void connect();
    }, delay);
    delay = Math.min(60000, delay * 2);
  }
  async function connect() {
    if (!running) return;
    let token: string;
    try { token = await options.token(); } catch { return retry(); }
    if (!running) return;
    const connection = new WebSocket(options.url, { headers: { authorization: `Bearer ${token}` } });
    socket = connection;
    connection.on('open', () => {
      delay = 1000;
      options.onOpen?.();
    });
    connection.on('message', raw => {
      try {
        const frame = channelMessageSchema.safeParse(JSON.parse(raw.toString()));
        if (frame.success) options.onMessage(frame.data);
      } catch { return; }
    });
    connection.on('error', () => undefined);
    connection.on('close', () => {
      if (socket === connection) socket = undefined;
      retry();
    });
  }
  return {
    start() {
      if (running) return;
      running = true;
      void connect();
    },
    stop() {
      running = false;
      clearTimeout(timer);
      timer = undefined;
      socket?.close();
      socket = undefined;
    },
  };
}
