import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { z } from 'zod';
import { PORT } from './service.ts';

const portOf = (server: net.Server) => z.object({ port: z.number() }).loose().parse(server.address()).port;

const SILENT_HOSTS = ['pictures.test', 'api.anthropic.com', 'relay.openchamber.dev'];

export async function startOutside() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'parity-account-'));
  const file = (name: string) => path.join(root, name);
  const run = (...args: string[]) => execFileSync('openssl', args, { stdio: 'ignore' });
  run('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30', '-subj', '/CN=parity account', '-keyout', file('ca.key'), '-out', file('ca.pem'));
  run('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=parity', '-keyout', file('leaf.key'), '-out', file('leaf.csr'));
  writeFileSync(file('leaf.cnf'), 'subjectAltName=DNS:pictures.test,DNS:account.test\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n');
  run('x509', '-req', '-in', file('leaf.csr'), '-CA', file('ca.pem'), '-CAkey', file('ca.key'), '-CAcreateserial', '-days', '30', '-extfile', file('leaf.cnf'), '-out', file('leaf.pem'));
  writeFileSync(file('roots.pem'), `${readFileSync('/etc/ssl/certs/ca-certificates.crt', 'utf8')}\n${readFileSync(file('ca.pem'), 'utf8')}`);
  writeFileSync(file('hosts'), ['127.0.0.1 localhost', '::1 localhost', ...SILENT_HOSTS.map((host) => `127.0.0.1 ${host}`), ''].join('\n'), { mode: 0o644 });
  const pictures = new Map<string, { status: number; type: string; body: Buffer }>();
  const asked: { host: string; path: string; headers: { [name: string]: string } }[] = [];
  const connected: string[] = [];
  const secure = https.createServer({ key: readFileSync(file('leaf.key')), cert: readFileSync(file('leaf.pem')) }, (request, response) => {
    asked.push({ host: request.headers.host ?? '', path: request.url ?? '', headers: Object.fromEntries(Object.entries(request.headers).filter(([name]) => ['user-agent', 'authorization', 'cookie', 'accept'].includes(name)).map(([name, value]) => [name, String(value)])) });
    const found = pictures.get(request.url ?? '');
    response.writeHead(found?.status ?? 404, { 'content-type': found?.type ?? 'text/plain', connection: 'close' });
    response.end(found?.body ?? 'nothing');
  });
  await new Promise<void>((done) => secure.listen(0, '127.0.0.1', done));
  const account = tls.createServer({ key: readFileSync(file('leaf.key')), cert: readFileSync(file('leaf.pem')) }, (socket) => {
    const onward = net.connect(PORT, '127.0.0.1', () => { socket.pipe(onward).pipe(socket); });
    socket.on('error', () => onward.destroy());
    onward.on('error', () => socket.destroy());
  });
  await new Promise<void>((done) => account.listen(0, '127.0.0.1', done));
  const sockets = new Set<net.Socket>();
  const proxy = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket)).on('error', () => undefined);
    socket.once('data', (head) => {
      const target = /^CONNECT ([^ ]+) /.exec(head.toString('latin1'))?.[1];
      if (!target) { socket.end('HTTP/1.1 400 Only CONNECT\r\n\r\n'); return; }
      connected.push(target);
      const onward = net.connect(portOf(target.startsWith('account.test:') ? account : secure), '127.0.0.1', () => { socket.write('HTTP/1.1 200 Connected\r\n\r\n'); socket.pipe(onward).pipe(socket); });
      onward.on('error', () => socket.destroy());
    });
  });
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${portOf(proxy)}`, pictures, asked, connected,
    binds: ['--tmpfs', '/etc/ssl/certs', '--ro-bind', file('roots.pem'), '/etc/ssl/certs/ca-certificates.crt', '--ro-bind', file('ca.pem'), '/etc/ssl/certs/parity-ca.pem', '--ro-bind', file('hosts'), '/etc/hosts'],
    stop() { for (const socket of sockets) socket.destroy(); proxy.close(); secure.close(); account.close(); rmSync(root, { recursive: true, force: true }); },
  };
}
export type Outside = Awaited<ReturnType<typeof startOutside>>;
