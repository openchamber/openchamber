import { once } from 'node:events';
import fs from 'node:fs';
import http2 from 'node:http2';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { nodeUsesEnvProxy, useHttp1ForFetch } from './http1-fetch.mjs';

const nodeProxy = nodeUsesEnvProxy();

const [certDir, mode, client] = process.argv.slice(2);
const IDLE_TIMEOUT_MS = 4_000;

const server = http2.createSecureServer({
  key: fs.readFileSync(`${certDir}/key.pem`),
  cert: fs.readFileSync(`${certDir}/cert.pem`),
  allowHTTP1: true,
}, (request, response) => response.end(request.httpVersion));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;

const plain = net.createServer((socket) => {
  socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\ncontent-length: 5\r\nconnection: close\r\n\r\nplain'));
  socket.on('error', () => {});
});
plain.listen(0, '127.0.0.1');
await once(plain, 'listening');

let tunnels = 0;
let forwards = 0;
const proxy = net.createServer((socket) => {
  socket.once('data', (head) => {
    const line = head.toString('latin1');
    const target = /^CONNECT \S+:(\d+) /.exec(line);
    if (!target) {
      if (/^GET http:\/\/proxied\.invalid\/ /.test(line)) {
        forwards += 1;
        socket.end('HTTP/1.1 200 OK\r\ncontent-length: 5\r\nconnection: close\r\n\r\nplain');
        return;
      }
      socket.end('HTTP/1.1 405 Method Not Allowed\r\ncontent-length: 0\r\nconnection: close\r\n\r\n');
      return;
    }
    tunnels += 1;
    const upstream = net.connect(target[1] === '80' ? plain.address().port : port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
  });
  socket.on('error', () => {});
});
proxy.listen(0, '127.0.0.1');
await once(proxy, 'listening');
process.env.HTTPS_PROXY = `http://127.0.0.1:${proxy.address().port}`;
process.env.HTTP_PROXY = process.env.HTTPS_PROXY;

if (mode === 'http1') await useHttp1ForFetch();
const undici = await import('undici');
const send = client === 'undici' ? undici.fetch : fetch;

const loopback = await (await send(`https://localhost:${port}/`)).text();
const proxied = await send('https://proxied.invalid/').then((response) => response.text(), (error) => `failed: ${error.cause?.code ?? error.message}`);
const plainProxied = await send('http://proxied.invalid/').then((response) => (response.ok ? response.text() : `status ${response.status}`), (error) => `failed: ${error.cause?.code ?? error.message}`);
process.stdout.write(`${JSON.stringify({ nodeProxy, loopback, proxied, plainProxied, tunnels, forwards })}\n`);

const aborted = new AbortController();
const request = send(`https://localhost:${port}/`, { signal: aborted.signal });
aborted.abort();
await request.catch(() => {});
await delay(IDLE_TIMEOUT_MS + 1_500);
process.stdout.write('survived\n');
process.exit(0);
