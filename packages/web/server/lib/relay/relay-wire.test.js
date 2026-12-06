import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';

import { openRelayWire } from './relay-wire.js';
import { makeTestCert } from './test-cert.test-support.js';

const certificate = makeTestCert();
const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

const startSecureEcho = async ({ onPeer } = {}) => {
  const server = https.createServer({ key: certificate.key, cert: certificate.cert });
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (ws, req) => {
    ws.on('message', (data, binary) => ws.send(data, { binary }));
    onPeer?.(ws, req.socket);
  });
  const port = await listen(server);
  cleanups.push(() => {
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return port;
};

const runtimes = [
  ['Node', 'node', ['--import', new URL('../../../scripts/register-server-sources.mjs', import.meta.url).href]],
  ['Bun', process.versions.bun ? process.execPath : 'bun', []],
];

describe.skipIf(certificate === null)('the hub\'s relay wire', () => {
  it('opens over wss through an HTTPS_PROXY CONNECT tunnel and carries messages both ways', async () => {
    const port = await startSecureEcho();
    const connects = [];
    const proxy = http.createServer();
    proxy.on('connect', (req, client, head) => {
      connects.push(req.url);
      const upstream = net.connect(port, '127.0.0.1', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on('error', () => client.destroy());
      client.on('error', () => upstream.destroy());
    });
    const proxyPort = await listen(proxy);
    cleanups.push(() => { proxy.closeAllConnections(); return new Promise((resolve) => proxy.close(resolve)); });
    const wire = openRelayWire(`wss://relay.test:${port}/ws`, { ca: certificate.cert, env: { HTTPS_PROXY: `http://127.0.0.1:${proxyPort}` } });
    cleanups.push(() => wire.terminate());
    const echoed = await new Promise((resolve, reject) => {
      wire.onopen = () => wire.send(new Uint8Array([1, 2, 3]));
      wire.onmessage = (event) => resolve(event.data);
      wire.onclose = (event) => reject(new Error(`closed ${event.code} ${event.reason}`));
    });
    expect([...echoed]).toEqual([1, 2, 3]);
    expect(connects).toEqual([`relay.test:${port}`]);
  });

  it('reports a dial that fails as a close, without an open', async () => {
    const wire = openRelayWire('wss://127.0.0.1:1/ws', { ca: certificate.cert, env: {} });
    const closed = await new Promise((resolve) => {
      wire.onopen = () => resolve('opened');
      wire.onclose = (event) => resolve(event.code);
    });
    expect(closed).toBe(1006);
  });

  for (const [name, command, args] of runtimes) {
    it(`on ${name}, a reset over wss reaches a peer that stopped reading as ECONNRESET, not FIN`, async () => {
      let peerSocket = null;
      const peerSeen = new Promise((resolve) => {
        const onPeer = (_ws, socket) => {
          peerSocket = socket;
          socket.pause();
          socket.on('error', (error) => resolve(error.code));
          socket.on('end', () => resolve('FIN'));
        };
        startSecureEcho({ onPeer }).then((port) => runChild(port), (error) => resolve(String(error)));
      });
      const runChild = (port) => {
        const child = spawn(command, [...args, '--input-type=module', '--eval', `
          import { openRelayWire } from ${JSON.stringify(new URL('./relay-wire.js', import.meta.url).href)};
          const wire = openRelayWire('wss://127.0.0.1:${port}/ws', { ca: process.env.TEST_CA, env: {} });
          wire.onopen = async () => {
            const chunk = new Uint8Array(256 * 1024);
            while (wire.bufferedAmount < 4 * 1024 * 1024) {
              wire.send(chunk);
              await new Promise((resolve) => setImmediate(resolve));
            }
            wire.terminate();
            console.log('reset');
          };
          wire.onclose = () => undefined;
        `], { env: { ...process.env, TEST_CA: certificate.cert.toString() }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        cleanups.push(() => { child.kill(); });
        let stderr = '';
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.stdout.on('data', (chunk) => {
          if (String(chunk).includes('reset')) peerSocket?.resume();
        });
        child.on('exit', (code) => { if (code !== 0 && code !== null) peerSocket?.emit('error', Object.assign(new Error(stderr), { code: `child exited ${code}: ${stderr}` })); });
      };
      expect(await peerSeen).toBe('ECONNRESET');
    }, 20_000);
  }
});
