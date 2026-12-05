import { EventEmitter } from 'node:events';
import { WebSocketServer } from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { openOutboundWebSocket } from '../relay/host-client.js';
import { CHANNEL_BACKOFF_CAP_MS, CHANNEL_HANDSHAKE_MS, CHANNEL_PING_MS, CHANNEL_REVOKED_CLOSE, createAccountChannel } from './channel.js';

const fakeSockets = () => {
  const opened = [];
  const openSocket = vi.fn((url, protocols) => {
    const socket = Object.assign(new EventEmitter(), {
      url,
      protocols,
      send: vi.fn(),
      close: vi.fn(),
      terminate: vi.fn(),
    });
    opened.push(socket);
    return socket;
  });
  return { opened, openSocket };
};

const silent = { warn: () => {} };

afterEach(() => {
  vi.useRealTimers();
});

describe('account channel', () => {
  it('offers the channel protocol with the token and hands connect notices over', async () => {
    const server = new WebSocketServer({ port: 0, handleProtocols: (protocols) => (protocols.has('openchamber.channel') ? 'openchamber.channel' : false) });
    const seen = new Promise((resolve) => {
      server.on('connection', (socket, request) => {
        resolve({ path: request.url, protocols: request.headers['sec-websocket-protocol'].split(',').map((value) => value.trim()), selected: socket.protocol });
        socket.send(JSON.stringify({ t: 'sync', namespace: 'notes' }));
        socket.send(JSON.stringify({ t: 'connect', instanceId: 'inst_1' }));
      });
    });
    await new Promise((resolve) => server.once('listening', resolve));
    const onConnect = vi.fn();
    const channel = createAccountChannel({
      target: () => ({ apiUrl: `http://127.0.0.1:${server.address().port}`, token: 'oc_app_secret' }),
      onConnect,
      openSocket: openOutboundWebSocket,
      logger: silent,
    });
    try {
      channel.sync();
      expect(await seen).toEqual({ path: '/v1/account/channel', protocols: ['openchamber.channel', 'token.oc_app_secret'], selected: 'openchamber.channel' });
      await vi.waitFor(() => expect(onConnect).toHaveBeenCalledTimes(1));
      expect(onConnect).toHaveBeenCalledWith({ t: 'connect', instanceId: 'inst_1' });
    } finally {
      channel.stop();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('pings every four minutes while open', () => {
    vi.useFakeTimers();
    const { opened, openSocket } = fakeSockets();
    const channel = createAccountChannel({ target: () => ({ apiUrl: 'https://api.test', token: 't' }), onConnect: () => {}, openSocket, logger: silent });
    channel.sync();
    expect(opened[0].url).toBe('wss://api.test/v1/account/channel');
    opened[0].emit('open');
    vi.advanceTimersByTime(CHANNEL_PING_MS - 1);
    expect(opened[0].send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(opened[0].send).toHaveBeenCalledWith('ping');
    vi.advanceTimersByTime(CHANNEL_PING_MS);
    expect(opened[0].send).toHaveBeenCalledTimes(2);
    channel.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on an upgrade that does not finish in time and reconnects', () => {
    vi.useFakeTimers();
    const { opened, openSocket } = fakeSockets();
    const channel = createAccountChannel({ target: () => ({ apiUrl: 'https://api.test', token: 't' }), onConnect: () => {}, openSocket, logger: silent });
    channel.sync();
    vi.advanceTimersByTime(CHANNEL_HANDSHAKE_MS - 1);
    expect(opened[0].terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(opened[0].terminate).toHaveBeenCalledTimes(1);
    opened[0].emit('close', 1006);
    vi.advanceTimersByTime(1_000);
    expect(opened).toHaveLength(2);
    channel.stop();
  });

  it('drops a channel that stops answering pings and keeps one that answers', () => {
    vi.useFakeTimers();
    const { opened, openSocket } = fakeSockets();
    const channel = createAccountChannel({ target: () => ({ apiUrl: 'https://api.test', token: 't' }), onConnect: () => {}, openSocket, logger: silent });
    channel.sync();
    opened[0].emit('open');
    for (let tick = 0; tick < 4; tick += 1) {
      vi.advanceTimersByTime(CHANNEL_PING_MS);
      opened[0].emit('message', Buffer.from('pong'), false);
    }
    expect(opened[0].terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CHANNEL_PING_MS * 3);
    expect(opened[0].terminate).toHaveBeenCalledTimes(1);
    channel.stop();
  });

  it('reconnects with a doubling delay capped at ten minutes', () => {
    vi.useFakeTimers();
    const { opened, openSocket } = fakeSockets();
    const channel = createAccountChannel({ target: () => ({ apiUrl: 'https://api.test', token: 't' }), onConnect: () => {}, openSocket, logger: silent });
    channel.sync();
    const delays = [];
    for (let attempt = 0; attempt < 12; attempt += 1) {
      opened.at(-1).emit('close', 1006);
      const before = opened.length;
      let waited = 0;
      while (opened.length === before) {
        vi.advanceTimersByTime(1_000);
        waited += 1_000;
      }
      delays.push(waited);
    }
    expect(delays.slice(0, 4)).toEqual([1_000, 2_000, 4_000, 8_000]);
    expect(Math.max(...delays)).toBe(CHANNEL_BACKOFF_CAP_MS);
    channel.stop();
  });

  it('closes when the lease ends and stays closed until a lease returns', () => {
    vi.useFakeTimers();
    const { opened, openSocket } = fakeSockets();
    let target = { apiUrl: 'https://api.test', token: 't' };
    const channel = createAccountChannel({ target: () => target, onConnect: () => {}, openSocket, logger: silent });
    channel.sync();
    opened[0].emit('open');
    target = null;
    vi.advanceTimersByTime(CHANNEL_PING_MS);
    expect(opened[0].close).toHaveBeenCalled();
    expect(opened[0].send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CHANNEL_BACKOFF_CAP_MS);
    expect(opened).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    target = { apiUrl: 'https://api.test', token: 't' };
    channel.sync();
    expect(opened).toHaveLength(2);
    channel.stop();
  });

  it('stops after a revoked close or an unauthorized upgrade until the owner changes', () => {
    vi.useFakeTimers();
    const { opened, openSocket } = fakeSockets();
    let target = { apiUrl: 'https://api.test', token: 'first' };
    const channel = createAccountChannel({ target: () => target, onConnect: () => {}, openSocket, logger: silent });
    channel.sync();
    opened[0].emit('open');
    opened[0].emit('close', CHANNEL_REVOKED_CLOSE);
    vi.advanceTimersByTime(CHANNEL_BACKOFF_CAP_MS);
    channel.sync();
    expect(opened).toHaveLength(1);

    target = { apiUrl: 'https://api.test', token: 'second' };
    channel.sync();
    expect(opened).toHaveLength(2);
    opened[1].emit('error', new Error('Unexpected server response: 401'));
    opened[1].emit('close', 1006);
    vi.advanceTimersByTime(CHANNEL_BACKOFF_CAP_MS);
    channel.sync();
    expect(opened).toHaveLength(2);
    channel.stop();
  });
});
