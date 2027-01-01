// The doors that matrix.ts does not open: a public tunnel with its one-time link, and WebSocket upgrades.
// The same ordered steps go to the old server and to the Blood one.
//   bun stand.ts <state.json> <old checkout> --tunnel blood=<server binary>   (in another shell)
//   bun doors.ts <state.json> [b|blood]
import http from 'node:http';
import { tokens, TUNNEL_HOST } from './fixtures.ts';
import type { Server } from './stand.ts';

const [statePath = '', target = 'blood'] = process.argv.slice(2);
const { servers } = await Bun.file(statePath).json() as { servers: Server[] };
const pair = [servers.find((item) => item.name === 'a'), servers.find((item) => item.name === target)] as [Server, Server];

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };
type Ask = { method?: string; path: string; headers?: Record<string, string>; body?: string; socket?: boolean };
const ask = (server: Server, { method = 'GET', path, headers = {}, body, socket }: Ask) => new Promise<Answer>((done, fail) => {
  const at = new URL(server.url);
  const upgrade: Record<string, string> = socket ? { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'aW52ZW50ZWQta2V5LTAxMg==' } : {};
  const request = http.request({ host: at.hostname, port: at.port, method, path, headers: { host: at.host, ...upgrade, ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }), ...headers } });
  request.setTimeout(20000, () => request.destroy(new Error('no answer in 20 s')));
  request.on('upgrade', (reply, stream) => { stream.destroy(); done({ status: reply.statusCode ?? 0, headers: reply.headers, body: '<socket>' }); });
  request.on('response', (reply) => {
    const parts: Buffer[] = [];
    reply.on('data', (part: Buffer) => parts.push(part));
    reply.on('end', () => done({ status: reply.statusCode ?? 0, headers: reply.headers, body: Buffer.concat(parts).toString() }));
    reply.on('error', fail);
  });
  request.on('error', fail);
  request.end(body);
});

// Random and clock values differ between any two servers.
const calm = (text: string, server: Server) => text.replaceAll(new RegExp(`:${new URL(server.url).port}\\b(?=[,}])`, 'g'), ':0').replaceAll(new URL(server.url).port, '<port>')
  .replaceAll(/<!doctype html><title>\w+<\/title>\s*/g, '<page>')
  .replaceAll(/connect\?t=[\w-]+/g, 'connect?t=<token>').replaceAll(/oc_tunnel_session=[^;]{8,}/g, 'oc_tunnel_session=<session>')
  .replaceAll(/oc_ui_session_<port>=[^;]{8,}/g, 'oc_ui_session_<port>=<session>')
  .replaceAll(/"timestamp":"[^"]+"/g, '"timestamp":"<now>"').replaceAll(/\b1[789]\d{11}\b/g, '0').replaceAll(/oc_url_[\w-]+/g, '<url token>')
  .replaceAll(/"(challenge|requestId|id|tunnelId|secret|fingerprint|token|pairingId)":"[^"]{9,}"/g, '"$1":"<random>"')
  .replaceAll(/<!doctype html>[\s\S]*<pre>(.*)<\/pre>[\s\S]*/gi, 'error page: $1')
  // The old page quotes the parser, which names the engine.
  .replaceAll(/error page: (SyntaxError: .*|Bad Request)/g, 'error page: broken body').replaceAll(/"(bootstrapExpiresAt|expiresInMs|remainingMs)":\d+/g, '"$1":0')
  .replaceAll(/(Expires|expires)=[^;]+GMT/g, 'Expires=<date>').replaceAll(/"sessionId":"[^"]+"/g, '"sessionId":"<id>"')
  .replaceAll(/"(cpuLoad|memoryAvailable|diskFree|pid|port|openCodePort)":[\d.]+/g, '"$1":0').replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<iso>');
const shown = ['content-type', 'set-cookie', 'location', 'cache-control', 'access-control-allow-origin', 'vary', 'referrer-policy', 'x-robots-tag', 'retry-after', 'sec-websocket-protocol'];
const order = (value: unknown): unknown => (Array.isArray(value) ? value.map(order)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, order(item)])) : value);
const face = (answer: Answer, server: Server) => {
  let body = calm(answer.body, server);
  try { body = JSON.stringify(order(JSON.parse(body))); } catch { /* text */ }
  return [`${answer.status}`, ...shown.map((name) => `${name}: ${calm(String(answer.headers[name] ?? ''), server)}`), `body: ${body}`];
};

let steps = 0;
let wrong = 0;
const both = async (name: string, make: (server: Server, at: 0 | 1) => Ask): Promise<[Answer, Answer]> => {
  const failed = (error: unknown): Answer => ({ status: 0, headers: {}, body: String(error) });
  const [old, now] = await Promise.all(pair.map((server, at) => ask(server, make(server, at as 0 | 1)).catch(failed))) as [Answer, Answer];
  steps += 1;
  const [left, right] = [face(old, pair[0]), face(now, pair[1])];
  // A page for a phone in a tunnel and an error of a dropped connection read the same once the status agrees.
  const rows = left.flatMap((line, i) => (line === right[i] ? [] : [`    ${line.slice(0, 420)}\n    -> ${String(right[i]).slice(0, 420)}`]));
  if (rows.length > 0) { wrong += 1; console.log(`${name}\n${rows.join('\n')}`); }
  return [old, now];
};

const own = (server: Server) => ({ origin: server.url, 'sec-fetch-site': 'same-origin' });
const away = { host: TUNNEL_HOST, 'x-forwarded-proto': 'https', 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9' };
const site = { ...away, origin: `https://${TUNNEL_HOST}`, 'sec-fetch-site': 'same-origin' };
const keys: Record<string, (server: Server) => Record<string, string>> = {
  none: () => ({}), owner: (server) => ({ cookie: server.cookie }),
  // The browser names the session cookie after the port it sees, and a public address shows none.
  'owner there': (server) => ({ cookie: `oc_ui_session=${server.cookie.split('=')[1] ?? ''}` }),
  device: () => ({ authorization: `Bearer ${tokens.paired}` }), machine: () => ({ authorization: `Bearer ${tokens.hub}` }),
  revoked: () => ({ authorization: `Bearer ${tokens.revoked}` }),
};
const visits: [string, string, string?][] = [
  ['GET', '/'], ['GET', '/health'], ['GET', '/auth/session'], ['POST', '/auth/session', '{"password":"wrong"}'], ['DELETE', '/auth/session'],
  ['GET', '/auth/passkey/status'], ['POST', '/auth/passkey/authenticate/options', '{}'], ['POST', '/auth/passkey/register/options', '{}'],
  ['GET', '/api/passkeys'], ['POST', '/auth/url-token', '{}'], ['POST', '/api/auth/reset', '{"password":"wrong"}'],
  ['GET', '/api/version'], ['GET', '/api/session'], ['GET', '/api/client-auth/clients'], ['GET', '/api/client-auth/pairing/transports'], ['GET', '/api/client-auth/connection/candidates'],
  ['POST', '/api/client-auth/pairing/sessions', '{"serverUrl":"HTTP://192.0.2.7:80/x/?q#h"}'], ['POST', '/api/client-auth/pairing/redeem', '{}'],
  ['POST', '/api/client-auth/pairing/sessions', '{}'], ['GET', '/api/system/info'], ['GET', '/api/system/free-port'], ['GET', '/api/diagnostics/local-files'],
  ['GET', '/api/openchamber/tunnel/status'], ['GET', '/api/openchamber/node/status'], ['GET', '/api/config/settings'], ['GET', '/api/unknown-address'],
];
const walk = async (title: string, frame: (server: Server) => Record<string, string>, more: (server: Server, at: 0 | 1) => Record<string, string>) => {
  // A signed-in reset ends every session, and the steps after it would compare nothing but refusals.
  for (const [method, path, body] of visits.filter(([, item]) => item !== '/api/auth/reset' || !/owner|device|machine/.test(title) || title.startsWith('tunnel'))) await both(`${title} | ${method} ${path}`, (server, at) => ({ method, path, body, headers: { ...frame(server), ...more(server, at) } }));
};
const sockets = async (title: string, frame: (server: Server) => Record<string, string>, more: (server: Server, at: 0 | 1) => Record<string, string>) => {
  for (const path of ['/api/event/ws', '/api/global/event/ws', '/api/terminal/ws', '/api/dictation/ws']) {
    await both(`${title} | socket ${path}`, (server, at) => ({ path, socket: true, headers: { ...frame(server), ...more(server, at) } }));
  }
};

// What becomes of an open socket: the old server closes it with the access that opened it.
const hold = (server: Server, path: string, headers: Record<string, string>) => new Promise<{ open: () => boolean; end: () => void }>((done) => {
  const at = new URL(server.url);
  let open = false;
  const request = http.request({ host: at.hostname, port: at.port, path, headers: { host: at.host, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'aW52ZW50ZWQta2V5LTAxMg==', ...headers } });
  request.on('upgrade', (_, stream) => {
    open = true;
    stream.on('close', () => { open = false; }).on('end', () => { open = false; }).on('error', () => { open = false; }).resume();
    done({ open: () => open, end: () => stream.destroy() });
  });
  const no = () => done({ open: () => false, end: () => undefined });
  request.on('response', no);
  request.on('error', no);
  request.end();
});
const held = async (title: string, path: string, headers: (server: Server, at: 0 | 1) => Record<string, string>, then?: () => Promise<unknown>) => {
  steps += 1;
  const sockets = [await hold(pair[0], path, headers(pair[0], 0)), await hold(pair[1], path, headers(pair[1], 1))];
  await Bun.sleep(1000);
  const before = sockets.map((item) => item.open());
  await then?.();
  await Bun.sleep(2500);
  const seen = sockets.map((item, at) => `${before[at] ? 'open' : 'closed'}, then ${item.open() ? 'open' : 'closed'}`);
  for (const item of sockets) item.end();
  console.log(`held ${title}: old ${seen[0]}, new ${seen[1]}`);
  if (seen[0] !== seen[1]) wrong += 1;
};

// A stand without a password shows its sockets and the public address. PARITY_TUNNEL=1 goes on to a tunnel there too.
if (!process.env.PARITY_TUNNEL && (await ask(pair[0], { path: '/auth/session' })).body.includes('"disabled":true')) {
  for (const path of ['/api/event/ws', '/api/global/event/ws', '/api/terminal/ws', '/api/dictation/ws']) await held(`without a password ${path}`, path, own);
  const named = (server: Server) => ({ ...away, host: new URL(server.url).host });
  const faked = { 'sec-websocket-key': 'aW52ZW50ZWQta2V5LTAxMg==' };
  for (const role of ['none', 'device', 'machine', 'revoked']) {
    const key = keys[role] as (server: Server) => Record<string, string>;
    await sockets(`stranger ${role}`, named, key);
    await walk(`stranger ${role}`, named, key);
    await walk(`stranger ${role} with the key of a socket`, (server) => ({ ...named(server), ...faked }), key);
    await both(`stranger ${role} writes with the key of a socket`, (server) => ({ method: 'POST', path: '/api/session/ses_invented/prompt', body: '{}', headers: { ...named(server), ...faked, ...key(server) } }));
  }
  console.log(`${steps} steps, ${wrong} differ`);
  process.exit(wrong > 0 ? 1 : 0);
}

const transit = { 'x-opencode-directory': '/nodes/invented-node/p/project' };
const machineWalk = async (title: string, frame: (server: Server) => Record<string, string>) => {
  for (const [method, path, body] of [['GET', '/api/fs/read?path=%2Fp%2Fproject%2Fa.txt'], ['POST', '/api/session/ses_invented/prompt', '{}'], ['POST', '/api/session', '{}'], ['PUT', '/api/routing', '{}'], ['GET', '/api/routing'],
    ['PUT', '/api/quota/credentials/invented', '{}'], ['GET', '/api/session'], ['GET', '/api/version'], ['GET', '/api/terminal/sessions']] as [string, string, string?][]) {
    await both(`${title} to a third one | ${method} ${path}`, (server) => ({ method, path, body, headers: { ...frame(server), ...transit, authorization: `Bearer ${tokens.hub}` } }));
    await both(`${title} | ${method} ${path}`, (server) => ({ method, path, body, headers: { ...frame(server), authorization: `Bearer ${tokens.hub}` } }));
  }
};
await machineWalk('local machine', own);

// Sockets first, while no tunnel is open.
for (const [role, key] of Object.entries(keys)) {
  await sockets(`local ${role}`, own, key);
  await sockets(`local ${role} foreign origin`, () => ({ origin: 'https://elsewhere.invalid' }), key);
  await sockets(`local ${role} no origin`, () => ({}), key);
  await sockets(`local ${role} null origin`, () => ({ origin: 'null' }), key);
  await sockets(`local ${role} app origin`, () => ({ origin: 'openchamber-ui://app' }), key);
}
for (const [role, key] of Object.entries(keys)) await walk(`public host before a tunnel, ${role}`, () => site, key);
await both('link without a tunnel', () => ({ path: '/connect?t=invented-token', headers: away }));

const started = await both('start', (server) => ({ method: 'POST', path: '/api/openchamber/tunnel/start', body: '{"provider":"cloudflare","mode":"quick"}', headers: { ...own(server), cookie: server.cookie } }));
await both('status while open', (server) => ({ path: '/api/openchamber/tunnel/status', headers: { ...own(server), cookie: server.cookie } }));
console.log(`tunnel open: old ${started[0].status}, new ${started[1].status}`);
const links = started.map((answer) => { try { return new URL(JSON.parse(answer.body).connectUrl as string); } catch { return new URL('http://invalid/connect?t=none'); } });
for (const [role, key] of Object.entries(keys)) {
  await walk(`tunnel ${role}`, () => site, key);
  await sockets(`tunnel ${role}`, () => site, key);
}
await both('wrong link', () => ({ path: '/connect?t=invented-token', headers: away }));
await both('empty link', () => ({ path: '/connect', headers: away }));
await both('link on the own address', (_, at) => ({ path: `/connect${links[at]?.search}x`, headers: {} }));
const entered = await both('link', (_, at) => ({ path: `/connect${links[at]?.search}`, headers: away }));
const session = (_: Server, at: 0 | 1) => ({ cookie: String(entered[at].headers['set-cookie']?.[0] ?? '').split(';')[0] as string });
await both('link again', (_, at) => ({ path: `/connect${links[at]?.search}`, headers: away }));
await walk('tunnel visitor', () => site, session);
await sockets('tunnel visitor', () => site, session);
await sockets('tunnel visitor foreign origin', () => ({ ...away, origin: 'https://elsewhere.invalid' }), session);
await walk('tunnel visitor on the own address', own, session);
await walk('tunnel visitor with a device key', () => site, (server, at) => ({ ...session(server, at), authorization: `Bearer ${tokens.paired}` }));
await walk('tunnel visitor with another public host', () => ({ ...site, host: 'chamber.example.test', origin: 'https://chamber.example.test' }), session);
await both('visitors seen', (server) => ({ path: '/api/openchamber/tunnel/status', headers: { ...own(server), cookie: server.cookie } }));
await both('visitor changes a setting', (server, at) => ({ method: 'PUT', path: '/api/config/settings', body: '{"locale":"uk"}', headers: { ...site, ...session(server, at) } }));
await both('visitor from a foreign page', (server, at) => ({ method: 'PUT', path: '/api/config/settings', body: '{"locale":"uk"}', headers: { ...away, origin: 'https://elsewhere.invalid', 'sec-fetch-site': 'cross-site', ...session(server, at) } }));
await machineWalk('tunnel machine', () => site);
const stop = () => both('stop', (server) => ({ method: 'POST', path: '/api/openchamber/tunnel/stop', body: '{}', headers: { ...own(server), cookie: server.cookie } }));
await held('tunnel visitor at a terminal, then stop', '/api/terminal/ws', (server, at) => ({ ...site, ...session(server, at) }), stop);
await walk('visitor after stop', () => site, session);
await walk('visitor after stop on the own address', own, session);
// How each address reads a body: another type, broken, empty, a list, and fields of the wrong kind.
const odd = '{"label":7,"password":7,"clientLabel":7,"clientKind":7,"pairingId":7,"secret":7,"scope":7,"agentsOff":7,"requestId":7,"ids":7,"slots":"x"}';
const bodies: [string, string, string][] = [['text', 'text/plain', '{"label":"x"}'], ['broken', 'application/json', '{broken'], ['empty', 'application/json', ''],
  ['list', 'application/json', '[]'], ['null', 'application/json', 'null'], ['odd fields', 'application/json; charset=utf-8', odd], ['mark', 'application/json', '\ufeff{"label":"x"}'],
  ['twice', 'application/json', '{"label":"x","label":"y"}'], ['extra', 'application/json', '{"label":"x","unknown":1}']];
const readers: [string, string, string][] = [['owner', 'POST', '/auth/url-token'], ['owner', 'POST', '/auth/passkey/register/options'], ['owner', 'POST', '/auth/passkey/register/verify'],
  ['owner', 'PATCH', '/api/passkeys/pk_invented01'], ['owner', 'POST', '/api/client-auth/clients'], ['owner', 'POST', '/api/client-auth/pairing/sessions'],
  ['owner', 'PATCH', '/api/client-auth/clients/client-paired-1'], ['none', 'POST', '/api/client-auth/pairing/redeem'], ['device', 'POST', '/api/client-auth/clients/hub-exchange'],
  ['machine', 'POST', '/api/openchamber/node/outbox/ack'], ['machine', 'PUT', '/api/openchamber/node/slots'], ['machine', 'POST', '/api/openchamber/node/workflow-agent'],
  ['none', 'POST', '/auth/passkey/authenticate/options'], ['none', 'POST', '/auth/passkey/authenticate/verify'], ['none', 'POST', '/auth/session']];
for (const [role, method, path] of readers) for (const [name, type, body] of bodies) {
  await both(`body ${name} | ${role} ${method} ${path}`, (server) => ({ method, path, body, headers: { ...own(server), ...keys[role]?.(server), 'content-type': type } }));
}
await held('device at a terminal, then revoked', '/api/terminal/ws', (server) => ({ ...own(server), authorization: `Bearer ${tokens.paired}` }),
  () => both('revoke a device', (server) => ({ method: 'DELETE', path: '/api/client-auth/clients/client-paired-1', headers: { ...own(server), cookie: server.cookie } })));
await held('machine at a terminal, then revoked', '/api/terminal/ws', (server) => ({ ...own(server), authorization: `Bearer ${tokens.hub}` }),
  () => both('revoke a machine', (server) => ({ method: 'DELETE', path: '/api/client-auth/clients/client-hub-1', headers: { ...own(server), cookie: server.cookie } })));
await both('reset with a body nobody reads', (server) => ({ method: 'POST', path: '/api/auth/reset', body: '{"password":"wrong"}', headers: { ...own(server), cookie: server.cookie } }));
await both('owner after reset', (server) => ({ path: '/auth/session', headers: { ...own(server), cookie: server.cookie } }));
console.log(`${steps} steps, ${wrong} differ`);
process.exit(wrong > 0 ? 1 : 0);
