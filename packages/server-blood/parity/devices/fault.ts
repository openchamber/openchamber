import { spawnSync } from 'bun';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { calm } from './calm.ts';
import { readJson, recordOf, textOf } from './json.ts';
import { scene, type Run } from './scene.ts';

const accept = (key: string) => createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
const opened = (key: string, extra = '') => `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept(key)}\r\n${extra}\r\n`;
const closing = (code: number, reason: string) => Buffer.concat([Buffer.from([0x88, 2 + reason.length, code >> 8, code & 255]), Buffer.from(reason)]);
const text = (value: string) => Buffer.concat([Buffer.from([0x81, value.length]), Buffer.from(value)]);

const say = async (run: Run, label: string, relayUrl: string) => {
  await run.ask({ method: 'POST', path: '/api/openchamber/relay/disable', body: {} });
  const asked = await run.ask({ method: 'POST', path: '/api/openchamber/relay/enable', body: { relayUrl } });
  let seen = recordOf(null);
  await run.until(async () => { seen = recordOf(readJson((await run.ask({ path: '/api/openchamber/relay/status' })).body)); return seen.relayUrl === relayUrl && textOf(seen.lastError) !== ''; }, 20);
  run.note(label, readJson(calm(JSON.stringify({ enabled: asked.status, state: seen.state, lastError: seen.lastError }))));
};
const serve = async (run: Run, label: string, server: net.Server | http.Server | https.Server, scheme = 'ws', host = '127.0.0.1') => {
  const open = new Set<net.Socket>();
  server.on('connection', (socket: net.Socket) => { open.add(socket); socket.on('error', () => socket.destroy()); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('the relay of the scene has no port');
  const port = address.port;
  const before = run.note;
  await say({ ...run, note: (name, value) => before(name, readJson(JSON.stringify(value).replaceAll(`:${port}`, ':<port>'))) }, label, `${scheme}://${host}:${port}/ws`);
  for (const socket of open) socket.destroy();
  server.close();
};
const raw = (answer: (key: string, socket: net.Socket) => void) => net.createServer((socket) => {
  let head = '';
  socket.on('data', (part) => { if (head.includes('\r\n\r\n')) return; head += part.toString('latin1'); if (head.includes('\r\n\r\n')) answer(/sec-websocket-key: (.*)\r/i.exec(head)?.[1] ?? '', socket); });
});

scene({ name: 'why the relay is out of reach', steps: async (run) => {
  await say(run, 'no such name', 'wss://relay.invalid/ws');
  await say(run, 'refused', 'ws://127.0.0.1:9/ws');
  await say(run, 'no network', 'ws://203.0.113.9:9/ws');
  for (const status of [301, 404, 503]) await serve(run, `answer ${status}`, http.createServer((_, reply) => { reply.writeHead(status, { location: 'http://127.0.0.1:9/' }); reply.end('no'); }));
  await serve(run, 'hangs up', raw((_, socket) => socket.end()));
  await serve(run, 'breaks off', raw((_, socket) => socket.resetAndDestroy()));
  await serve(run, 'no HTTP', raw((_, socket) => socket.end('hello\r\n\r\n')));
  await serve(run, 'an accept of another key', raw((_, socket) => socket.write(opened('other'))));
  await serve(run, 'no upgrade header', raw((key, socket) => socket.write(opened(key).replace('Upgrade: websocket\r\n', ''))));
  await serve(run, 'a protocol nobody asked for', raw((key, socket) => socket.write(opened(key, 'Sec-WebSocket-Protocol: x\r\n'))));
  await serve(run, 'an extension nobody asked for', raw((key, socket) => socket.write(opened(key, 'Sec-WebSocket-Extensions: x\r\n'))));
  await serve(run, 'silent', net.createServer(() => undefined));
} });

scene({ name: 'why the relay closed', steps: async (run) => {
  const after = (send: Buffer | null) => raw((key, socket) => { setTimeout(() => socket.on('data', () => socket.end(Buffer.from([0x88, 2, 3, 232]))), 250); socket.write(opened(key)); setTimeout(() => { if (send) socket.write(send); else socket.destroy(); }, 300); });
  await serve(run, 'with a code and words', after(closing(4003, 'not allowed')));
  await serve(run, 'with a code', after(closing(1011, '')));
  await serve(run, 'replaced', after(closing(4001, 'replaced')));
  await serve(run, 'without a code', after(Buffer.from([0x88, 0])));
  await serve(run, 'retired', after(text('{"type":"relay-retire","code":4003,"reason":"gone"}')));
  await serve(run, 'cut off', after(null));
} });

scene({ name: 'why the certificate of a relay is refused', steps: async (run) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'parity-certificates-'));
  const file = (name: string) => path.join(dir, name);
  const openssl = (...args: string[]) => { const made = spawnSync(['openssl', ...args], { cwd: dir }); if (made.exitCode !== 0) throw new Error(made.stderr.toString()); };
  const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'];
  const root = (name: string) => openssl('req', '-x509', ...key, '-days', '30', '-subj', `/CN=${name}`, '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost', '-keyout', `${name}.key`, '-out', `${name}.pem`);
  const leaf = (name: string, issuer: string, san: string, from = '20200101000000Z', until = '20900101000000Z') => {
    openssl('req', ...key, '-subj', `/CN=${name}`, '-addext', `subjectAltName=${san}`, '-keyout', `${name}.key`, '-out', `${name}.csr`);
    openssl('ca', '-batch', '-notext', '-config', 'ca.cnf', '-cert', `${issuer}.pem`, '-keyfile', `${issuer}.key`, '-in', `${name}.csr`, '-startdate', from, '-enddate', until, '-out', `${name}.pem`);
  };
  await Bun.write(file('ca.cnf'), '[ca]\ndefault_ca=lab\n[lab]\ndatabase=index.txt\nnew_certs_dir=.\nrand_serial=yes\ndefault_md=sha256\npolicy=any\ncopy_extensions=copy\nunique_subject=no\n[any]\ncommonName=supplied\n');
  await Bun.write(file('index.txt'), '');
  root('self');
  root('unknown');
  leaf('stranger', 'unknown', 'IP:127.0.0.1');
  const own = [readFileSync(run.authority.certificate, 'utf8'), readFileSync(run.authority.key, 'utf8')];
  await Bun.write(file('lab.pem'), own[0] ?? '');
  await Bun.write(file('lab.key'), own[1] ?? '');
  leaf('expired', 'lab', 'IP:127.0.0.1', '20200101000000Z', '20200201000000Z');
  leaf('early', 'lab', 'IP:127.0.0.1', '20900101000000Z', '20910101000000Z');
  leaf('elsewhere', 'lab', 'DNS:else.example,DNS:*.else.example');
  const pem = (name: string) => readFileSync(file(`${name}.pem`), 'utf8');
  const secure = (name: string, chain: string[] = [name]) => https.createServer({ key: readFileSync(file(`${name}.key`), 'utf8'), cert: chain.map(pem).join('') }, (_, reply) => { reply.end(); });
  await serve(run, 'self-signed', secure('self'), 'wss');
  await serve(run, 'of an unknown authority', secure('stranger'), 'wss');
  await serve(run, 'of an unknown authority, sent along', secure('stranger', ['stranger', 'unknown']), 'wss');
  await serve(run, 'expired', secure('expired'), 'wss');
  await serve(run, 'not valid yet', secure('early'), 'wss');
  await serve(run, 'of another address', secure('elsewhere'), 'wss');
  await serve(run, 'of another name', secure('elsewhere'), 'wss', 'localhost');
  await serve(run, 'no TLS there', http.createServer((_, reply) => { reply.end(); }), 'wss');
  rmSync(dir, { recursive: true, force: true });
} });

scene({ name: 'a server that leaves the relay to another', start: false, steps: async (run) => {
  const relay = { OPENCHAMBER_RELAY_URL: 'ws://127.0.0.1:9/ws' };
  const status = async (label: string) => { const seen = recordOf(readJson((await run.ask({ path: '/api/openchamber/relay/status' })).body)); run.note(label, { enabled: seen.enabled, state: seen.state, lastError: seen.lastError }); };
  await run.start([], relay);
  await run.ask({ method: 'POST', path: '/api/client-auth/pairing/sessions', body: { label: 'Lab', includeRelay: true } });
  await run.stop();
  await run.start([], { ...relay, OPENCHAMBER_RELAY_HOST: 'off' });
  await Bun.sleep(2000);
  await status('status');
  await run.ask({ method: 'POST', path: '/api/openchamber/relay/reset-identity', body: {} });
  await Bun.sleep(500);
  await status('a new identity');
  await run.ask({ method: 'POST', path: '/api/client-auth/pairing/sessions', body: { label: 'Lab', includeRelay: true, allowedClientKinds: ['hub'] } });
  await Bun.sleep(1000);
  await status('a link');
} });
