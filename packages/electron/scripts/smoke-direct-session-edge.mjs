import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import nodeNet from 'node:net';
import path from 'node:path';

import { attachWebSocketFixture } from './websocket-fixture.mjs';

export const EDGE_COOKIE = 'edge_session_8152';

export const cookieHasEdgeSession = (cookie) => String(cookie || '').split(';').some((part) => part.trim().startsWith(`${EDGE_COOKIE}=`));

export const generateCertificates = (profile) => {
  const directory = path.join(profile, 'certs');
  fs.mkdirSync(directory, { recursive: true });
  const caKey = path.join(directory, 'ca.key');
  const caCert = path.join(directory, 'ca.crt');
  const serverKey = path.join(directory, 'server.key');
  const serverCsr = path.join(directory, 'server.csr');
  const serverCert = path.join(directory, 'server.crt');
  const extensions = path.join(directory, 'server.ext');
  fs.writeFileSync(extensions, 'subjectAltName=IP:127.0.0.1\n');
  const quiet = { stdio: 'ignore' };
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', caKey, '-out', caCert, '-days', '2', '-subj', '/CN=OpenChamber 8152 Test CA'], quiet);
  execFileSync('openssl', ['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', serverKey, '-out', serverCsr, '-subj', '/CN=127.0.0.1'], quiet);
  execFileSync('openssl', ['x509', '-req', '-in', serverCsr, '-CA', caCert, '-CAkey', caKey, '-CAcreateserial', '-out', serverCert, '-days', '2', '-extfile', extensions], quiet);
  return {
    caName: 'OpenChamber 8152 Test CA',
    key: fs.readFileSync(serverKey),
    cert: fs.readFileSync(serverCert),
  };
};

export const startDevServer = async () => {
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/plain');
    response.end(`dev-server:${request.url}`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, port: server.address().port };
};

export const startEdgeServer = async ({ key, cert, upstreamPort, edgeLog }) => {
  const server = https.createServer({ key, cert }, (request, response) => {
    const url = new URL(request.url, 'https://127.0.0.1');
    edgeLog.push({ path: `${url.pathname}${url.search}`, headers: request.headers });
    if (url.pathname.startsWith('/slow')) {
      response.writeHead(302, { location: `/login?next=${encodeURIComponent(url.pathname)}` });
      response.end();
      return;
    }
    if (url.pathname === '/login') {
      if (request.method === 'POST') {
        let body = '';
        request.on('data', (chunk) => { body += chunk; });
        request.on('end', () => {
          const next = new URLSearchParams(body).get('next') || '/';
          response.writeHead(302, {
            'set-cookie': `${EDGE_COOKIE}=ok; Path=/; HttpOnly; SameSite=Lax`,
            location: next.startsWith('/') ? next : '/',
          });
          response.end();
        });
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(`<!doctype html><form method="post" action="/login"><input type="hidden" name="next" value="${url.searchParams.get('next') || '/'}"><button id="sign-in">Sign in</button></form>`);
      return;
    }
    if (!cookieHasEdgeSession(request.headers.cookie)) {
      response.writeHead(302, { location: `/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}` });
      response.end();
      return;
    }
    if (url.pathname.endsWith('/api/redirect')) {
      response.writeHead(302, { location: `/login?next=${encodeURIComponent(url.pathname)}` });
      response.end();
      return;
    }
    const forwarded = http.request({
      host: '127.0.0.1',
      port: upstreamPort,
      path: request.url,
      method: request.method,
      headers: request.headers,
    }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode, upstreamResponse.headers);
      upstreamResponse.pipe(response);
      response.on('close', () => {
        upstreamResponse.destroy();
        forwarded.destroy();
      });
    });
    forwarded.on('error', () => {
      response.statusCode = 502;
      response.end('edge-502');
    });
    request.pipe(forwarded);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `https://127.0.0.1:${server.address().port}` };
};

export const attachFixtureSocket = (edgeServer, { devPort, previewConnections, edgeUpgrades }) => attachWebSocketFixture(edgeServer, {
  authorize: (request) => {
    const url = new URL(request.url, 'https://127.0.0.1');
    return url.pathname.startsWith('/a/') && cookieHasEdgeSession(request.headers.cookie);
  },
  redirect: (request) => {
    const url = new URL(request.url, 'https://127.0.0.1');
    return url.pathname.endsWith('/api/event/ws') && url.searchParams.get('redirect') === '1' ? '/login' : null;
  },
  onUpgrade: (request) => {
    const url = new URL(request.url, 'https://127.0.0.1');
    edgeUpgrades.push({ path: `${url.pathname}${url.search}`, headers: request.headers });
  },
  onConnection: (connection, request) => {
    if (String(request.url).includes('/api/dev-tunnel')) {
      const preview = nodeNet.connect(devPort, '127.0.0.1');
      previewConnections.add(connection);
      connection.onMessage((message) => preview.write(message.data));
      preview.on('data', (chunk) => connection.send(chunk, true));
      connection.onClose(() => {
        previewConnections.delete(connection);
        preview.destroy();
      });
      return;
    }
    connection.onMessage((message) => connection.send(message.data, message.binary));
  },
});
