import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { createAccountChannels } from '../openchamber-account/channel.js';
import { attachAccountWake } from '../openchamber-account/server.js';
import { accountKeysChannel } from './server.js';

const setup = () => {
  const sockets = [];
  const openSocket = vi.fn((url, protocols) => {
    const socket = Object.assign(new EventEmitter(), { url, protocols, send: vi.fn(), close: vi.fn(), terminate: vi.fn() });
    sockets.push(socket);
    return socket;
  });
  const channels = createAccountChannels({ openSocket, logger: { warn: () => {} } });
  return { sockets, channels };
};

const credential = { accountId: 'acc_1', apiUrl: 'https://api.test', token: 'oc_app_t', deviceId: 'dev_1' };

describe('account keys channel', () => {
  it('goes through the shared hub: parsed storage notices, open as { t: open }, other types ignored', () => {
    const { sockets, channels } = setup();
    const onMessage = vi.fn();
    const close = accountKeysChannel(channels)(credential, onMessage);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].protocols).toEqual(['openchamber.channel', 'token.oc_app_t']);
    sockets[0].emit('open');
    sockets[0].emit('message', Buffer.from(JSON.stringify({ t: 'connect', instanceId: 'inst_1' })), false);
    sockets[0].emit('message', Buffer.from(JSON.stringify({ t: 'keys' })), false);
    expect(onMessage.mock.calls).toEqual([[{ t: 'open' }], [{ t: 'keys' }]]);
    close();
    expect(sockets[0].close).toHaveBeenCalled();
    channels.stop();
  });

  it('shares the owner device socket with the relay wake', () => {
    const { sockets, channels } = setup();
    const account = {
      ownerApi: () => ({ apiUrl: credential.apiUrl, token: credential.token }),
      lease: () => ({ accountId: 'acc_1', instanceId: 'inst_1' }),
      onAccess: () => () => {},
      endpointsChanged: vi.fn(),
    };
    const relayService = { getStatus: vi.fn(async () => ({ connectedClients: 0 })), reconcile: vi.fn(async () => {}) };
    const onMessage = vi.fn();
    const closeKeys = accountKeysChannel(channels)(credential, onMessage);
    const { wake, dispose } = attachAccountWake({ account, relayService, channels });
    expect(sockets).toHaveLength(1);
    sockets[0].emit('open');
    sockets[0].emit('message', Buffer.from(JSON.stringify({ t: 'connect', instanceId: 'inst_1' })), false);
    expect(wake.active()).toBe(true);
    closeKeys();
    expect(sockets[0].close).not.toHaveBeenCalled();
    dispose();
    expect(sockets[0].close).toHaveBeenCalled();
    channels.stop();
  });
});
