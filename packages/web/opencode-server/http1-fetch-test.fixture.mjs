import { once } from 'node:events';
import fs from 'node:fs';
import http2 from 'node:http2';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { useHttp1ForFetch } from './http1-fetch.mjs';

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

let tunnels = 0;
const proxy = net.createServer((socket) => {
  socket.once('data', () => {
    tunnels += 1;
    const upstream = net.connect(port, '127.0.0.1', () => {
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

if (mode === 'http1') await useHttp1ForFetch();
const undici = await import('undici');
const send = client === 'undici' ? undici.fetch : fetch;

const loopback = await (await send(`https://localhost:${port}/`)).text();
const proxied = await send('https://proxied.invalid/').then((response) => response.text(), (error) => `failed: ${error.cause?.code ?? error.message}`);
process.stdout.write(`${JSON.stringify({ loopback, proxied, tunnels })}\n`);

const aborted = new AbortController();
const request = send(`https://localhost:${port}/`, { signal: aborted.signal });
aborted.abort();
await request.catch(() => {});
await delay(IDLE_TIMEOUT_MS + 1_500);
process.stdout.write('survived\n');
process.exit(0);
