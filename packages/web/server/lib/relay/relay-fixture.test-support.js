import http from 'node:http';
import { WebSocketServer } from 'ws';

import { exportPublicKeyJwk, generateEcdhKeyPair } from './e2ee.js';
import { startRelayHost } from './host-client.js';

// The relay's broker on loopback: it pairs each client with a data leg of the
// one host. It brokers only; it does not authenticate like the production relay.
export const startRelayBroker = async ({ onClient } = {}) => {
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise((resolve) => relay.on('listening', resolve));
  let control = null;
  const clients = new Map();
  const clientUrls = [];
  relay.on('connection', (socket, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    if (role === 'host-control') {
      control = socket;
      socket.send(JSON.stringify({ type: 'sync', connectionIds: [...clients.keys()] }));
      return;
    }
    if (role === 'client') {
      clientUrls.push(url);
      const connectionId = `fixture-${clientUrls.length}`;
      const client = { socket, host: null, waiting: [] };
      clients.set(connectionId, client);
      onClient?.(socket);
      control?.send(JSON.stringify({ type: 'connected', connectionId }));
      socket.on('message', (data, binary) => {
        if (client.host) client.host.send(data, { binary });
        else client.waiting.push({ data, binary });
      });
      socket.on('close', () => {
        clients.delete(connectionId);
        client.host?.send(JSON.stringify({ type: 'relay-retire', code: 1001, reason: 'Client disconnected' }));
      });
      return;
    }
    const client = clients.get(url.searchParams.get('connectionId'));
    if (!client) {
      socket.close(1001);
      return;
    }
    client.host = socket;
    for (const frame of client.waiting.splice(0)) socket.send(frame.data, { binary: frame.binary });
    socket.on('message', (data, binary) => client.socket.send(data, { binary }));
  });
  return {
    relayUrl: `ws://127.0.0.1:${relay.address().port}/ws`,
    clientUrls,
    close: () => {
      for (const socket of relay.clients) socket.terminate();
      relay.close();
    },
  };
};

// A relay room on loopback: one host (the real host-client and tunnel-host)
// behind the broker, and the given request handler as the host's own server.
export const startRelayFixture = async (handler, { onUpgrade, onClient } = {}) => {
  const upstream = http.createServer(handler);
  if (onUpgrade) upstream.on('upgrade', onUpgrade);
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const broker = await startRelayBroker({ onClient });
  const { relayUrl, clientUrls } = broker;
  const keys = await generateEcdhKeyPair();
  const host = startRelayHost({
    relayUrl,
    localPort: upstream.address().port,
    identity: { serverId: 'fixture', hostEncPrivateKey: keys.privateKey, signRelayAuth: () => ({ ts: 0, sig: '', pk: '' }) },
    logger: { info: () => {}, warn: () => {}, error: () => {}, log: () => {} },
  });
  return {
    route: { kind: 'relay', relayUrl, serverId: 'fixture', hostEncPubJwk: await exportPublicKeyJwk(keys.publicKey) },
    clientUrls,
    close: () => {
      host.stop();
      broker.close();
      upstream.closeAllConnections();
      upstream.close();
    },
  };
};
