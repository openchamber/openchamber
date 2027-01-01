// Send the same requests to the old stand and the Blood stand in state.json.
// bun c-probe.ts <state.json> [filter]
import { readFileSync } from 'node:fs';

const [statePath, filter] = process.argv.slice(2);
if (!statePath) throw new Error('Usage: c-probe.ts <state.json> [filter]');
const state = JSON.parse(readFileSync(statePath, 'utf8'));
const old = state.servers.find((s: any) => s.name === 'old');
const blood = state.servers.find((s: any) => s.name === 'blood');
if (!old || !blood) throw new Error('both servers needed');

type Probe = {
  name: string;
  method?: string;
  path: string;
  auth?: 'owner' | 'none' | 'client';
  clientToken?: string;
  body?: string;
  headers?: Record<string, string>;
  rawPath?: boolean;
  timeout?: number;
};

const json = (value: unknown) => JSON.stringify(value);
const probes: Probe[] = [];
const add = (name: string, method: string, path: string, extra: Partial<Probe> = {}) =>
  probes.push({ name, method, path, ...extra });

// Pages, static files, headers, HEAD, caching.
for (const path of [
  '/health', '/robots.txt', '/', '/index.html', '/other.html', '/nested/page.html', '/unknown-page',
  '/assets/index-abc123.js', '/assets/index-abc123.css', '/assets/missing.js', '/assets/missing',
  '/app.js', '/sw.js', '/manifest.webmanifest', '/manifest.webmanifest?pwa_name=Lab&orientation=portrait',
  '/favicon.ico', '/logo.png', '/data.json', '/nested', '/nested/', '/api-unknown', '/index.html?x=1',
]) {
  add(`owner GET ${path}`, 'GET', path);
  add(`anon GET ${path}`, 'GET', path, { auth: 'none' });
  add(`owner HEAD ${path}`, 'HEAD', path);
}
add('anon HEAD /', 'HEAD', '/', { auth: 'none' });
add('anon HEAD /health', 'HEAD', '/health', { auth: 'none' });
add('owner GET /health accept text/html', 'GET', '/health', { headers: { accept: 'text/html' } });
add('owner GET /manifest no accept', 'GET', '/manifest.webmanifest', { headers: { accept: '' } });
add('anon GET /manifest no cookie', 'GET', '/manifest.webmanifest', { auth: 'none', headers: { accept: '' } });
add('owner GET /index.html accept json', 'GET', '/index.html', { headers: { accept: 'application/json' } });
add('GET /health wrong method POST', 'POST', '/health', { body: '{}' });
add('GET /robots.txt wrong method POST', 'POST', '/robots.txt', { body: '{}' });
add('GET / wrong method PUT', 'PUT', '/', { body: '{}' });

// System, version, diagnostics, config reload, desktop.
add('owner GET /api/version', 'GET', '/api/version');
add('anon GET /api/version', 'GET', '/api/version', { auth: 'none' });
add('owner GET /api/version query', 'GET', '/api/version?x=1');
add('POST /api/version wrong method', 'POST', '/api/version', { body: '{}' });
add('owner GET /api/system/info', 'GET', '/api/system/info');
add('anon GET /api/system/info', 'GET', '/api/system/info', { auth: 'none' });
add('owner GET /api/system/info query', 'GET', '/api/system/info?x=1');
add('owner GET /api/system/free-port', 'GET', '/api/system/free-port');
add('anon GET /api/system/free-port', 'GET', '/api/system/free-port', { auth: 'none' });
add('owner GET /api/system/free-port query', 'GET', '/api/system/free-port?x=1');
add('owner POST /api/system/probe-url empty', 'POST', '/api/system/probe-url', { body: '{}' });
add('owner POST /api/system/probe-url missing url', 'POST', '/api/system/probe-url', { body: json({}) });
add('owner POST /api/system/probe-url wrong type', 'POST', '/api/system/probe-url', { body: json({ url: 42 }) });
add('owner POST /api/system/probe-url non loopback', 'POST', '/api/system/probe-url', { body: json({ url: 'http://example.com/' }) });
add('owner POST /api/system/probe-url loopback', 'POST', '/api/system/probe-url', { body: json({ url: `http://127.0.0.1:${state.stub}/api/info` }) });
add('owner POST /api/system/probe-url loopback missing', 'POST', '/api/system/probe-url', { body: json({ url: `http://127.0.0.1:${state.stub}/nope` }) });
add('owner POST /api/system/probe-url extra', 'POST', '/api/system/probe-url', { body: json({ url: 'http://127.0.0.1:1/', extra: 1 }) });
add('owner POST /api/system/probe-url bad json', 'POST', '/api/system/probe-url', { body: '{' });
add('anon POST /api/system/probe-url', 'POST', '/api/system/probe-url', { auth: 'none', body: json({ url: 'http://127.0.0.1:1/' }) });
add('GET /api/system/probe-url wrong method', 'GET', '/api/system/probe-url');
add('owner GET /api/diagnostics/local-files', 'GET', '/api/diagnostics/local-files');
add('anon GET /api/diagnostics/local-files', 'GET', '/api/diagnostics/local-files', { auth: 'none' });
add('owner GET /api/diagnostics/local-files query', 'GET', '/api/diagnostics/local-files?x=1');
add('POST /api/diagnostics/local-files wrong method', 'POST', '/api/diagnostics/local-files', { body: '{}' });
add('owner GET /api/diagnostics/opencode-load', 'GET', '/api/diagnostics/opencode-load');
add('anon GET /api/diagnostics/opencode-load', 'GET', '/api/diagnostics/opencode-load', { auth: 'none' });
add('owner POST /api/config/reload empty', 'POST', '/api/config/reload', { body: '{}' });
add('anon POST /api/config/reload', 'POST', '/api/config/reload', { auth: 'none', body: '{}' });
add('owner POST /api/config/reload bad json', 'POST', '/api/config/reload', { body: '{' });
add('GET /api/config/reload wrong method', 'GET', '/api/config/reload');
add('owner GET /api/desktop/work', 'GET', '/api/desktop/work', { timeout: 700 });
add('anon GET /api/desktop/work', 'GET', '/api/desktop/work', { auth: 'none', timeout: 700 });
add('owner GET /api/desktop/work query', 'GET', '/api/desktop/work?x=1', { timeout: 700 });
add('POST /api/desktop/work wrong method', 'POST', '/api/desktop/work', { body: '{}' });

// OpenChamber self-update, policy, metadata, titles, zen, realtime sse.
for (const path of [
  '/api/openchamber/enterprise-policy', '/api/openchamber/models-metadata', '/api/openchamber/release-notes',
  '/api/openchamber/update-check', '/api/openchamber/update-shells', '/api/openchamber/space-task-title',
  '/api/zen/models',
]) {
  add(`owner GET ${path}`, 'GET', path);
  add(`anon GET ${path}`, 'GET', path, { auth: 'none' });
  add(`owner GET ${path}?x=1`, 'GET', `${path}?x=1`);
}
for (const query of [
  '?version=1.0.0', '?version=0.0.0', '?version=bad', '?version=1.0.0&since=0.9.0', '?version=1.0.0&since=bad',
  '?version=', '?version=1.0.0&since=1.1.0', '?version=1.0.0&extra=1',
]) {
  add(`owner GET release-notes ${query}`, 'GET', `/api/openchamber/release-notes${query}`);
}
add('owner GET release-notes POST wrong method', 'POST', '/api/openchamber/release-notes', { body: '{}' });
add('owner POST update-install empty', 'POST', '/api/openchamber/update-install', { body: '{}' });
add('anon POST update-install', 'POST', '/api/openchamber/update-install', { auth: 'none', body: '{}' });
add('owner GET update-install wrong method', 'GET', '/api/openchamber/update-install');
add('owner GET space-task-title ?spaceId=abc', 'GET', '/api/openchamber/space-task-title?spaceId=abc');
add('owner GET space-task-title ?id=abc', 'GET', '/api/openchamber/space-task-title?id=abc');
add('owner GET realtime-proxy/sse', 'GET', '/api/openchamber/realtime-proxy/sse', { timeout: 1000 });
add('anon GET realtime-proxy/sse', 'GET', '/api/openchamber/realtime-proxy/sse', { auth: 'none', timeout: 1000 });

// Tunnel routes.
for (const [method, path, body] of [
  ['GET', '/api/openchamber/tunnel/providers', undefined],
  ['GET', '/api/openchamber/tunnel/check', undefined],
  ['GET', '/api/openchamber/tunnel/status', undefined],
  ['GET', '/api/openchamber/tunnel/doctor', undefined],
  ['POST', '/api/openchamber/tunnel/doctor', '{}'],
  ['POST', '/api/openchamber/tunnel/doctor', json({ provider: 'nope' })],
  ['POST', '/api/openchamber/tunnel/start', '{}'],
  ['POST', '/api/openchamber/tunnel/start', json({ provider: 'nope' })],
  ['POST', '/api/openchamber/tunnel/start', json({ provider: 'cloudflare', mode: 'nope' })],
  ['POST', '/api/openchamber/tunnel/start', json({ provider: 'cloudflare', mode: 'quick', extra: 1 })],
  ['POST', '/api/openchamber/tunnel/stop', '{}'],
  ['POST', '/api/openchamber/tunnel/stop', ''],
  ['PUT', '/api/openchamber/tunnel/managed-remote-token', '{}'],
  ['PUT', '/api/openchamber/tunnel/managed-remote-token', json({ token: '' })],
  ['PUT', '/api/openchamber/tunnel/managed-remote-token', json({ token: 5 })],
  ['PUT', '/api/openchamber/tunnel/managed-remote-token', json({ token: 'fake-token', extra: 1 })],
] as [string, string, string | undefined][]) {
  const suffix = body === undefined ? '' : body === '{}' ? ' empty' : ` ${body.slice(0, 40)}`;
  add(`owner ${method} ${path}${suffix}`, method, path, { body: body ?? (method === 'GET' ? undefined : '{}') });
}
for (const path of [
  '/api/openchamber/tunnel/providers', '/api/openchamber/tunnel/check', '/api/openchamber/tunnel/status',
  '/api/openchamber/tunnel/doctor', '/api/openchamber/tunnel/managed-remote-token', '/api/openchamber/tunnel/start',
  '/api/openchamber/tunnel/stop',
]) {
  add(`anon GET ${path}`, 'GET', path, { auth: 'none' });
  add(`owner POST ${path} wrong?`, 'POST', path, { body: '{}' });
}

// Node routes.
const nodePaths: [string, string][] = [
  ['PUT', '/api/openchamber/node/icon'],
  ['GET', '/api/openchamber/node/outbox'],
  ['POST', '/api/openchamber/node/outbox/ack'],
  ['GET', '/api/openchamber/node/projects'],
  ['POST', '/api/openchamber/node/projects/files'],
  ['POST', '/api/openchamber/node/projects/files/copy'],
  ['GET', '/api/openchamber/node/projects/files/key'],
  ['POST', '/api/openchamber/node/projects/files/sealed-copy'],
  ['PUT', '/api/openchamber/node/satellite/projects'],
  ['PUT', '/api/openchamber/node/slots'],
  ['GET', '/api/openchamber/node/status'],
  ['POST', '/api/openchamber/node/workflow-agent'],
];
for (const [method, path] of nodePaths) {
  const body = method === 'GET' ? undefined : '{}';
  add(`owner ${method} ${path}`, method, path, { body });
  add(`anon ${method} ${path}`, method, path, { auth: 'none', body });
  add(`owner GET ${path} wrong?`, 'GET', path);
  add(`owner OPTIONS ${path}`, 'OPTIONS', path);
}
add('owner GET /api/openchamber/node/projects?project=abc', 'GET', '/api/openchamber/node/projects?project=abc');
add('owner PUT /api/openchamber/node/icon valid?', 'PUT', '/api/openchamber/node/icon', { body: json({ icon: 'lucide:star' }) });
add('owner PUT /api/openchamber/node/slots valid?', 'PUT', '/api/openchamber/node/slots', { body: json({ slots: [] }) });
add('owner POST /api/openchamber/node/outbox/ack valid?', 'POST', '/api/openchamber/node/outbox/ack', { body: json({ ids: [] }) });
add('owner POST /api/openchamber/node/workflow-agent valid?', 'POST', '/api/openchamber/node/workflow-agent', { body: json({ name: 'x' }) });
add('owner GET /api/openchamber/node/projects/files/key query', 'GET', '/api/openchamber/node/projects/files/key?path=x');

// Client auth and pairing.
for (const [method, path, body] of [
  ['GET', '/api/client-auth/clients', undefined],
  ['POST', '/api/client-auth/clients', '{}'],
  ['POST', '/api/client-auth/clients', json({ label: 'phone' })],
  ['POST', '/api/client-auth/clients', json({ label: 42 })],
  ['POST', '/api/client-auth/clients', json({ label: 'phone', clientKind: 'phone' })],
  ['POST', '/api/client-auth/clients', json({ label: 'phone', clientKind: 'nope' })],
  ['POST', '/api/client-auth/clients', json({ label: 'phone', extra: 1 })],
  ['DELETE', '/api/client-auth/clients', undefined],
  ['DELETE', '/api/client-auth/clients/unknown', undefined],
  ['PATCH', '/api/client-auth/clients/unknown', '{}'],
  ['PATCH', '/api/client-auth/clients/unknown', json({ label: 'renamed' })],
  ['POST', '/api/client-auth/clients/hub-exchange', '{}'],
  ['POST', '/api/client-auth/clients/hub-exchange', json({ code: 'bad' })],
  ['GET', '/api/client-auth/connection/candidates', undefined],
  ['GET', '/api/client-auth/pairing/transports', undefined],
  ['GET', '/api/client-auth/pairing/sessions', undefined],
  ['POST', '/api/client-auth/pairing/sessions', '{}'],
  ['POST', '/api/client-auth/pairing/sessions', json({ label: 'phone' })],
  ['POST', '/api/client-auth/pairing/sessions', json({ label: 42 })],
  ['POST', '/api/client-auth/pairing/sessions', json({ label: 'phone', extra: 1 })],
  ['DELETE', '/api/client-auth/pairing/sessions/unknown', undefined],
  ['POST', '/api/client-auth/pairing/redeem', '{}'],
  ['POST', '/api/client-auth/pairing/redeem', json({ code: 'bad' })],
  ['POST', '/api/client-auth/pairing/redeem', json({ token: 'bad' })],
  ['POST', '/api/client-auth/account-grant/redeem', '{}'],
  ['POST', '/api/client-auth/account-grant/redeem', json({ grant: 'bad' })],
] as [string, string, string | undefined][]) {
  const suffix = body === undefined ? '' : body === '{}' ? ' empty' : ` ${body.slice(0, 45)}`;
  add(`owner ${method} ${path}${suffix}`, method, path, { body });
  add(`anon ${method} ${path}${suffix}`, method, path, { auth: 'none', body });
}
add('owner GET /api/client-auth/clients query', 'GET', '/api/client-auth/clients?x=1');
add('owner DELETE /api/client-auth/clients/unknown query', 'DELETE', '/api/client-auth/clients/unknown?x=1');

// Connect page and tokens.
for (const path of ['/connect', '/connect?', '/connect?t=', '/connect?t=bad', '/connect?t=bad&extra=1']) {
  add(`owner GET ${path}`, 'GET', path);
  add(`anon GET ${path}`, 'GET', path, { auth: 'none' });
}
add('POST /connect wrong method', 'POST', '/connect', { body: '{}' });
add('anon POST /connect wrong method', 'POST', '/connect', { auth: 'none', body: '{}' });

const selected = probes.filter((p) => !filter || new RegExp(filter).test(p.name));

const HEADERS = new Set([
  'content-type', 'cache-control', 'etag', 'last-modified', 'vary', 'content-encoding',
  'x-content-type-options', 'x-robots-tag', 'referrer-policy', 'content-security-policy', 'location',
  'allow', 'retry-after', 'access-control-allow-origin', 'access-control-allow-credentials',
  'access-control-allow-headers', 'access-control-allow-methods', 'www-authenticate',
]);
const QUIET = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'x-powered-by']);

const near = (value: number) => Math.abs(value - Date.now()) < 86_400_000;
function calm(value: any, server: any): any {
  if (typeof value === 'number') return near(value) ? '<now ms>' : near(value * 1000) ? '<now s>' : value;
  if (typeof value === 'string') {
    let text = value;
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(text) && near(Date.parse(text))) return '<now iso>';
    text = text.replaceAll(server.url, '<server>').replaceAll(String(server.port), '<port>');
    text = text.replaceAll('/old/data', '/<server>/data').replaceAll('/blood/data', '/<server>/data')
      .replaceAll('/old/home', '/<server>/home').replaceAll('/blood/home', '/<server>/home')
      .replaceAll('/old', '/<server>').replaceAll('/blood', '/<server>');
    text = text.replaceAll(server.dir, '<serverDir>');
    text = text.replace(/[0-9a-f]{24}/g, (m) => /^[0-9a-f]{24}$/.test(m) ? '<id>' : m);
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(text)) return text;
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => calm(item, server));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (key === 'pid' && typeof item === 'number') return [key, '<pid>'];
    if (key === 'serverId' && typeof item === 'string') return [key, '<serverId>'];
    if (key === 'token' && typeof item === 'string' && item.length >= 40) return [key, '<secret>'];
    if (key === 'secret' && typeof item === 'string') return [key, '<secret>'];
    if (key === 'createdAt' || key === 'expiresAt' || key === 'startedAt' || key === 'timestamp' || key === 'bootstrapExpiresAt') return [key, typeof item === 'string' ? '<time>' : item];
    if (['port','localPort','openCodePort','tunnelPort'].includes(key) && typeof item === 'number') return [key, '<port>'];
    if (['version','openchamberVersion','currentVersion'].includes(key) && typeof item === 'string') return [key, '<version>'];
    return [key, calm(item, server)];
  }));
  return value;
}
function parseBody(body: string, server: any) {
  try { return { value: calm(JSON.parse(body), server), text: false }; }
  catch { return { value: calm(body, server), text: true }; }
}

async function once(server: any, probe: Probe) {
  const method = probe.method ?? 'GET';
  const headers: Record<string, string> = { accept: '*/*', 'accept-encoding': 'identity', ...(probe.headers ?? {}) };
  if (probe.auth !== 'none') {
    headers.cookie = server.cookie;
    headers.origin = server.url;
    headers['sec-fetch-site'] = 'same-origin';
    if (probe.auth === 'client' && probe.clientToken) headers.authorization = `Bearer ${probe.clientToken}`;
  }
  if (probe.body !== undefined && method !== 'GET' && method !== 'HEAD' && !('content-type' in headers)) {
    headers['content-type'] = 'application/json';
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), probe.timeout ?? 3000);
  try {
    const response = await fetch(server.url + probe.path, {
      method, headers, body: probe.body !== undefined && method !== 'GET' && method !== 'HEAD' ? probe.body : undefined,
      redirect: 'manual', signal: controller.signal,
    });
    let body = '';
    if (method !== 'HEAD') {
      try { body = await response.text(); } catch { body = '<body stream error>'; }
    }
    const responseHeaders: Record<string, string> = {};
    for (const [key, value] of response.headers) {
      const lower = key.toLowerCase();
      if (QUIET.has(lower)) continue;
      if (lower === 'etag' || lower === 'last-modified') responseHeaders[lower] = `<${lower}>`;
      else if (HEADERS.has(lower)) responseHeaders[lower] = String(calm(value, server));
    }
    return { status: response.status, headers: responseHeaders, ...parseBody(body, server), body, cookie: response.headers.get('set-cookie') };
  } catch (error: any) {
    return { status: 0, headers: {}, value: `ERROR ${error?.name}: ${error?.message}`, text: true, body: `ERROR ${error?.name}: ${error?.message}`, cookie: null };
  } finally {
    clearTimeout(timer);
  }
}

function sameSetCookie(a: string | null, b: string | null) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const attrs = (value: string) => value.replace(/^[^=]+=[^;]+/, 'NAME=TOKEN');
  return attrs(a) === attrs(b);
}

function form(reply: any) {
  if (!reply.text) return 'JSON';
  return /^<!doctype/i.test(String(reply.value)) ? 'a page' : 'plain text';
}
function canon(value: any): any {
  if (Array.isArray(value)) return value.map(canon);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canon(value[key])]));
  return value;
}
function sameValue(a: any, b: any) {
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}
function diff(a: any, b: any) {
  const reasons: string[] = [];
  if (a.status !== b.status) reasons.push(`status ${a.status} != ${b.status}`);
  const keys = new Set([...Object.keys(a.headers), ...Object.keys(b.headers)]);
  for (const key of [...keys].sort()) {
    if (key === 'content-type' && (a.status >= 400 || b.status >= 400)) continue;
    if (a.headers[key] !== b.headers[key]) reasons.push(`header ${key}: ${JSON.stringify(a.headers[key])} != ${JSON.stringify(b.headers[key])}`);
  }
  if (a.status >= 400 || a.text || b.text) {
    if (form(a) !== form(b) || !sameValue(a.value, b.value)) reasons.push(`body ${form(a)} != ${form(b)}`);
  } else if (!sameValue(a.value, b.value)) {
    reasons.push('body differs');
  }
  if (!sameSetCookie(a.cookie, b.cookie)) reasons.push('set-cookie differs');
  return reasons;
}

let passed = 0;
const failures: string[] = [];
for (const probe of selected) {
  const [a, b] = await Promise.all([once(old, probe), once(blood, probe)]);
  const reasons = diff(a, b);
  if (reasons.length === 0) {
    passed += 1;
    continue;
  }
  const lines = [`FAIL ${probe.name}  [${reasons.join('; ')}]`];
  lines.push(`  old  status=${a.status} ${JSON.stringify(a.value).slice(0, 2000)}`);
  lines.push(`  blood status=${b.status} ${JSON.stringify(b.value).slice(0, 2000)}`);
  failures.push(lines.join('\n'));
}
console.log(`passed ${passed}/${selected.length}`);
console.log(failures.join('\n'));
