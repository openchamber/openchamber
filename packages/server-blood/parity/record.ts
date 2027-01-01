// Writes the requests of the daily check with the answers of the old server.
//   bun record.ts <group> <catalog.json> <state.json> <cases.jsonl> [search result.json ...]
// Requests that need OpenCode stay out: the daily check runs without it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Pair } from './compare.ts';
import { PASSWORD, SERVER_ID, cookieNameFor, frameOf, sessionToken, strongRoles, tokens, type Frame } from './fixtures.ts';
import { decode, groups, valueTable, wrapCount, type Act, type Call, type Catalog, type Json } from './model.ts';
import type { Server } from './stand.ts';

const [name = '', catalogPath = '', statePath = '', out = '', ...results] = process.argv.slice(2);
const group = groups[name];
if (!group || !out) throw new Error('Usage: record.ts <group> <catalog.json> <state.json> <cases.jsonl> [result.json ...]');
const catalog: Catalog = await Bun.file(catalogPath).json();
const stateDoc = await Bun.file(statePath).json() as { old?: string; servers: Server[] };
const { servers } = stateDoc;
const old = servers[0] as Server;
// A group with its own roles (signin) seeds every state file from the first line of the cases.
const ownRoles = group.auths !== undefined;
const ownBaseline: Record<string, string> = {};
if (ownRoles) {
  for (const file of group.state) {
    const source = path.join(old.dir, 'data', file);
    if (!existsSync(source)) throw new Error(`Missing state file ${file}`);
    ownBaseline[file] = readFileSync(source, 'utf8');
  }
}
const pair = new Pair(group, ownRoles ? { ...catalog, baseline: ownBaseline } : catalog, [old]);
const table = valueTable(catalog);
// Live measurements, network calls and OpenCode work do not repeat in memory.
const skipOwnRoutes = new Set([
  'GET /api/diagnostics/local-files', 'GET /api/diagnostics/opencode-load', 'GET /api/system/free-port',
  'GET /api/openchamber/realtime-proxy/sse', 'GET /api/openchamber/update-check', 'GET /api/openchamber/models-metadata',
  'GET /api/zen/models', 'GET /api/desktop/work', 'POST /api/session', 'POST /api/config/reload',
  'GET /api/openchamber/tunnel/check', 'GET /api/openchamber/tunnel/doctor', 'POST /api/openchamber/tunnel/doctor',
]);
const local = group.routes.map((route, r) => ({ route, r })).filter(({ route }) => !route.upstream && !(ownRoles && skipOwnRoutes.has(`${route.method} ${route.path}`)));
const act = (r: number, more: Partial<Act> = {}): Act => ({ r, q: 0, p: 0, a: 0, w: 0, f: [], ...more });
const read = (call: Act): Act[] => {
  const path = group.routes[call.r]?.path;
  const back = group.routes.findIndex((route) => route.method === 'GET' && route.path === path);
  return group.routes[call.r]?.method === 'GET' || back < 0 ? [call] : [call, act(back, { p: call.p })];
};
const plans: Act[][] = [];
for (const { route, r } of ownRoles ? [] : local) {
  const queries = 1 + Object.values(route.query ?? {}).reduce((sum, list) => sum + list.length, 0);
  const values = Math.max(1, ...Object.values(route.params ?? {}).map((list) => list.length));
  for (let q = 0; q < queries; q += 1) plans.push(read(act(r, { q })));
  for (let p = 1; p < values; p += 1) plans.push(read(act(r, { p })));
  for (let a = 1; a < 5; a += 1) plans.push(read(act(r, { a })));
  if (route.method !== 'GET') for (let w = 1; w < Math.min(15, wrapCount); w += 1) plans.push([act(r, { w })]);
  // Change one and look at another: an answer must be about the one that was asked.
  const reader = group.routes.findIndex((item) => item.method === 'GET' && item.path === route.path);
  if (route.method !== 'GET' && values > 1 && reader >= 0) for (let v = 0; v < 12; v += 1) plans.push([act(r, { f: [{ k: 0, v }] }), act(reader, { p: 1 }), act(reader)]);
  if (route.body === 'schema') for (let v = 0; v < (catalog.bodies[`${route.method} ${route.path}`]?.length ?? 0); v += 1) plans.push(read(act(r, { f: [{ k: 0, v }] })));
  if (route.body === 'fields') {
    // Values the server keeps travel together, an ignored one goes alone: the new server may refuse the whole request over it.
    const kept = (k: number, nth: number) => { const key = catalog.keys[k] ?? ''; return (table[key] ?? []).map((_, v) => v).filter((v) => !catalog.ignored[key]?.includes(v))[nth]; };
    for (let nth = 0; nth < 6; nth += 1) for (let from = 0; from < catalog.keys.length; from += 10) {
      const f = Array.from({ length: 10 }, (_, i) => ({ k: from + i, v: kept(from + i, nth) })).filter((item): item is { k: number; v: number } => item.k < catalog.keys.length && item.v !== undefined);
      if (f.length > 0) plans.push(read(act(r, { f })));
    }
    // One setting alone, so a refused neighbour cannot hide it.
    for (let k = 0; k < catalog.keys.length; k += 1) { const v = kept(k, 1) ?? kept(k, 0); if (v !== undefined) plans.push([act(r, { f: [{ k, v }] })]); }
    // A setting that takes some words and not any word is a list of choices: every choice counts.
    for (const [k, key] of catalog.keys.entries()) {
      const list = table[key] ?? [];
      const takes = (v: number) => !catalog.ignored[key]?.includes(v);
      if (takes(list.indexOf('x'))) continue;
      for (const [v, value] of list.entries()) if (typeof value === 'string' && takes(v)) plans.push([act(r, { f: [{ k, v }] })]);
    }
    for (let k = 0; k < catalog.keys.length; k += 3) { const v = catalog.ignored[catalog.keys[k] ?? '']?.[(k / 3) % 4]; if (v !== undefined) plans.push([act(r, { f: [{ k, v }] })]); }
  }
}
// A few long mixed sequences. The numbers are fixed, so a new recording asks the same.
let seed = 20261231;
const roll = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % max; };
if (!ownRoles) for (let i = 0; i < 40; i += 1) plans.push(Array.from({ length: 8 }, () => {
  const { r } = local[roll(local.length)] as { r: number };
  const f = Array.from({ length: 1 + roll(5) }, () => ({ k: roll(catalog.keys.length), v: roll(200) })).filter(({ k, v }) => { const key = catalog.keys[k] ?? ''; return !catalog.ignored[key]?.includes(v % (table[key]?.length ?? 1)); });
  return act(r, { q: roll(3) === 0 ? roll(9) : 0, p: roll(5), f });
}));
const sequences: Call[][] = plans.map((plan) => plan.map((item) => decode(group, catalog, table, item)));
if (ownRoles) {
  const resolveTarget = (route: { path: string; params?: Record<string, string[]> }) => {
    let target = route.path;
    for (const [key, list] of Object.entries(route.params ?? {})) target = target.replace(`{${key}}`, encodeURIComponent(list[0] ?? ''));
    return target;
  };
  const sendsBody = (method: string) => method === 'POST' || method === 'PUT' || method === 'PATCH';
  const refusingOnly = new Set(['POST /api/system/shutdown', 'POST /api/auth/reset', 'POST /api/openchamber/update-install', 'POST /api/openchamber/tunnel/start']);
  const allowedRole = (route: { method: string; path: string }, role: string) => {
    if (route.path === '/api/unknown-address') return role === 'none';
    if (refusingOnly.has(`${route.method} ${route.path}`) && strongRoles.has(role)) return false;
    return true;
  };
  const makeCall = (route: { method: string; path: string; params?: Record<string, string[]> }, role: string, frame: string): Call => {
    const body = sendsBody(route.method) ? '{}' : null;
    return { method: route.method, route: `${route.method} ${route.path}`, target: resolveTarget(route), auth: role, frame,
      headers: body === null ? {} : { 'content-type': 'application/json' }, body, fields: [], shape: '', odd: false };
  };
  for (const { route } of local) for (const role of group.auths ?? []) if (allowedRole(route, role)) sequences.push([makeCall(route, role, 'plain')]);
  const frameTargets = ['GET /health', 'GET /auth/session', 'GET /api/version', 'GET /api/client-auth/clients'];
  for (const wanted of frameTargets) {
    const route = group.routes.find((item) => `${item.method} ${item.path}` === wanted);
    if (!route) throw new Error(`No representative route ${wanted}`);
    for (const frame of group.frames ?? []) {
      if (!frame.startsWith('host ') && !frame.startsWith('origin ')) continue;
      for (const role of ['none', 'owner']) if (allowedRole(route, role)) sequences.push([makeCall(route, role, frame)]);
    }
  }
}
for (const result of results) for (const cause of JSON.parse(readFileSync(result, 'utf8')).causes) {
  const calls = cause.calls as Call[];
  if (calls.every((call) => !group.routes.find((route) => `${route.method} ${route.path}` === call.route)?.upstream)) sequences.push(calls);
}
// Headers the in-memory test sends, with its local address and a mark for the login cookie.
const ownHeaders = (call: Call): Record<string, string> => {
  const memoryUrl = 'http://127.0.0.1:4321';
  const frame = frameOf((call.frame ?? 'plain') as Frame, memoryUrl);
  const headers: Record<string, string> = { ...call.headers, ...frame.headers, 'accept-encoding': 'identity' };
  const ownHost = new URL(memoryUrl).host;
  const effectiveHost = frame.headers['x-forwarded-host']?.split(',')[0]?.trim() || (frame.host ?? ownHost);
  headers.host = frame.host ?? ownHost;
  const cookieName = cookieNameFor(effectiveHost);
  const auth = call.auth;
  if (auth === 'owner') headers.cookie = `${cookieName}=<cookie>`;
  else if (auth === 'wrong cookie') headers.cookie = `${cookieName}=<wrong cookie>`;
  else if (auth === 'expired cookie') headers.cookie = `${cookieName}=${sessionToken('expired')}`;
  else if (auth === 'forged cookie') headers.cookie = `${cookieName}=${sessionToken('forged')}`;
  else if (auth === 'paired bearer' || auth === 'bearer and cookie') {
    headers.authorization = `Bearer ${tokens.paired}`;
    if (auth === 'bearer and cookie') headers.cookie = `${cookieName}=<cookie>`;
  } else if (auth === 'hub bearer') headers.authorization = `Bearer ${tokens.hub}`;
  else if (auth === 'revoked bearer') headers.authorization = `Bearer ${tokens.revoked}`;
  else if (auth === 'expired bearer') headers.authorization = `Bearer ${tokens.expired}`;
  else if (auth === 'unknown bearer') headers.authorization = `Bearer ${tokens.unknown}`;
  let originSet = frame.originSet === true;
  if (auth === 'foreign origin') { headers.origin = 'https://elsewhere.invalid'; headers['sec-fetch-site'] = 'cross-site'; originSet = true; }
  else if (auth === 'no origin') { delete headers.origin; delete headers['sec-fetch-site']; originSet = true; }
  if (!originSet) Object.assign(headers, { origin: memoryUrl, 'sec-fetch-site': 'same-origin' });
  const method = frame.method ?? call.method;
  if (method === 'OPTIONS' || method === 'GET' || method === 'HEAD') delete headers['content-type'];
  if (!('accept' in headers)) headers.accept = '*/*';
  return headers;
};
// Most answers are the same long document with one field changed. Keep only what differs from the first.
type Doc = Record<string, Json>;
const isDoc = (value: Json | undefined): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);
const base: Doc = {};
const shorter = (place: string, value: Json): Json => {
  if (!isDoc(value) || Object.keys(value).length < 20) return value;
  const first = (base[place] ??= value) as Doc;
  return { like: place, with: Object.fromEntries(Object.entries(value).filter(([key, item]) => !Bun.deepEquals(item, first[key]))), without: Object.keys(first).filter((key) => !Object.hasOwn(value, key)) };
};
const ownMask = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(ownMask);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    key === 'retryAfter' && typeof item === 'number' ? '<retryAfter>' : ownMask(item)]));
  return value;
};
let oldVersion = '0.0.0-dev';
if (ownRoles && stateDoc.old) {
  try { oldVersion = (JSON.parse(readFileSync(path.join(stateDoc.old, 'package.json'), 'utf8')) as { version?: string }).version ?? oldVersion; } catch { /* old built package without package.json */ }
}
const header: Record<string, Json> = { group: name, old: 'packages/web at ee5b826bb2', state: ownRoles ? ownBaseline : catalog.baseline };
if (ownRoles) Object.assign(header, { version: oldVersion, serverId: SERVER_ID, password: PASSWORD });
const lines = [JSON.stringify(header)];
const seen = new Set<string>();
let requests = 0;
for (const calls of sequences) {
  // Another method on these paths belongs to OpenCode.
  if (calls.some((call) => call.method !== call.route.split(' ')[0])) continue;
  const key = JSON.stringify(calls.map(({ method, target, auth, frame, headers, body }) => [method, target, auth, frame, headers, body]));
  if (seen.has(key)) continue;
  seen.add(key);
  // The id comes from the requests, so a new recording keeps the accepted list valid.
  await pair.reset();
  const steps: Json[] = [];
  for (const [i, call] of calls.entries()) {
    const { reply, files } = await pair.ask(old, call);
    const step: Record<string, Json> = { id: `${Bun.hash.crc32(key).toString(16).padStart(8, '0')}.${i + 1}`, method: call.method, target: call.target, auth: call.auth, type: call.headers['content-type'] ?? '', body: call.body,
      status: reply.status, replyType: reply.headers['content-type'] ?? '' };
    if (ownRoles) step.headers = ownHeaders(call);
    const ownFiles = ownRoles ? Object.fromEntries(Object.entries(files).filter(([file]) => group.state.includes(file)).map(([file, content]) => [file, ownMask(group.view ? group.view(file, content) : content)])) : files;
    const body = ownRoles ? ownMask(reply.body) : reply.body;
    // An error page of Express names files of this machine.
    if (reply.text) step.text = /^<!doctype/i.test(String(reply.body)) ? '<error page>' : reply.body; else step.json = shorter('answer', body);
    if (call.method !== 'GET') step.files = Object.fromEntries(Object.entries(ownFiles).filter(([file]) => group.state.includes(file)).map(([file, content]) => [file, shorter(file, content)]));
    steps.push(step);
    requests += 1;
    // Nothing changed, so there is nothing to read back.
    if (reply.status >= 400 && calls.length > 1) break;
  }
  lines.push(JSON.stringify(steps));
}
lines[0] = JSON.stringify({ ...JSON.parse(lines[0] as string), base });
writeFileSync(out, `${lines.join('\n')}\n`);
if (existsSync(out)) console.log(`${lines.length - 1} sequences, ${requests} requests, ${Math.round(readFileSync(out).length / 1024)} KiB`);
