import http from 'node:http';
import https from 'node:https';
import { WebSocketServer } from 'ws';

import { exportPublicKeyJwk, generateEcdhKeyPair } from './e2ee.js';
import { startRelayHost } from './host-client.js';

// A relay room on loopback: one host (the real host-client and tunnel-host)
// behind a broker that pairs one client leg with the host's data leg, and the
// given request handler as the host's own server. It brokers only; it does
// not authenticate like the production relay.
// With `tls` ({ key, cert }) the client leg is also served over wss on its own
// port and `route.relayUrl` points there; the host keeps the plain listener.
export const startRelayFixture = async (handler, { onUpgrade, onClient, tls } = {}) => {
  const upstream = http.createServer(handler);
  if (onUpgrade) upstream.on('upgrade', onUpgrade);
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise((resolve) => relay.on('listening', resolve));
  let control = null;
  let clientSocket = null;
  let hostData = null;
  const waiting = [];
  const clientUrls = [];
  const onConnection = (socket, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    if (role === 'host-control') {
      control = socket;
      socket.send(JSON.stringify({ type: 'sync', connectionIds: clientSocket ? ['fixture'] : [] }));
      return;
    }
    if (role === 'client') {
      clientUrls.push(url);
      clientSocket = socket;
      onClient?.(socket, req);
      hostData = null;
      control?.send(JSON.stringify({ type: 'connected', connectionId: 'fixture' }));
      socket.on('message', (data, binary) => {
        if (hostData) hostData.send(data, { binary });
        else waiting.push({ data, binary });
      });
      socket.on('close', () => {
        if (clientSocket === socket) clientSocket = null;
        hostData?.send(JSON.stringify({ type: 'relay-retire', code: 1001, reason: 'Client disconnected' }));
      });
      return;
    }
    hostData = socket;
    for (const frame of waiting.splice(0)) socket.send(frame.data, { binary: frame.binary });
    socket.on('message', (data, binary) => clientSocket?.send(data, { binary }));
  };
  relay.on('connection', onConnection);
  let secure = null;
  let secureRelay = null;
  if (tls) {
    secure = https.createServer({ key: tls.key, cert: tls.cert });
    secureRelay = new WebSocketServer({ server: secure });
    secureRelay.on('connection', onConnection);
    await new Promise((resolve) => secure.listen(0, '127.0.0.1', resolve));
  }
  const keys = await generateEcdhKeyPair();
  const relayUrl = `ws://127.0.0.1:${relay.address().port}/ws`;
  const host = startRelayHost({
    relayUrl,
    localPort: upstream.address().port,
    identity: { serverId: 'fixture', hostEncPrivateKey: keys.privateKey, signRelayAuth: () => ({ ts: 0, sig: '', pk: '' }) },
    logger: { info: () => {}, warn: () => {}, error: () => {}, log: () => {} },
  });
  return {
    route: { kind: 'relay', relayUrl: secure ? `wss://127.0.0.1:${secure.address().port}/ws` : relayUrl, serverId: 'fixture', hostEncPubJwk: await exportPublicKeyJwk(keys.publicKey) },
    clientUrls,
    clientCount: () => [...relay.clients, ...(secureRelay ? secureRelay.clients : [])].filter((socket) => socket === clientSocket).length,
    close: () => {
      host.stop();
      for (const socket of relay.clients) socket.terminate();
      relay.close();
      if (secureRelay) {
        for (const socket of secureRelay.clients) socket.terminate();
        secureRelay.close();
        secure.closeAllConnections();
        secure.close();
      }
      upstream.closeAllConnections();
      upstream.close();
    },
  };
};
