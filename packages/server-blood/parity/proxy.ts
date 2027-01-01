// Sends every case to the old server and the Blood server of a stand, one after
// another, and prints what differs. Response header differences are named once
// in a summary; shared headers are kept apart for their owner.
//   bun proxy.ts <cases.jsonl> <out.json> <state.json> [oldName,targetName]
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Server = { name: string; url: string; cookie: string; dir: string; hook: string; stub: string };
type State = { old: string; servers: Server[] };
type Case = {
  method: string; path: string; headers?: Record<string, string | string[]>; body?: string | null;
  who: 'owner' | 'none' | 'device' | 'hub'; note?: string;
};
type Tokens = { device: string; hub: string };
type Received = {
  method: string; path: string; query: string; headers: Record<string, string>; sha256: string; length: number;
};
type Side = {
  status: number; headers: Record<string, string>; body: unknown; bodyError: boolean;
  received: Received[]; cancelDelayMs?: number | null; error?: string;
};
type Diff = { kind: string; old: unknown; now: unknown };
type HeaderDiff = { name: string; old: string | undefined; now: string | undefined };

const args = process.argv.slice(2);
const [casesPath, outPath, statePath, pairArg] = args;
if (!casesPath || !outPath || !statePath) {
  console.error('Usage: bun proxy.ts <cases.jsonl> <out.json> <state.json> [oldName,targetName]');
  process.exit(2);
}

const HUB_SERVER_ID = 'parity-hub-server-01';
const QUIET_RESPONSE_HEADERS = new Set(['date', 'etag', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'x-powered-by']);
const SHARED_RESPONSE_HEADERS = new Set(['content-security-policy', 'referrer-policy', 'x-content-type-options', 'x-robots-tag', 'vary', 'cache-control']);
const isSharedHeader = (name: string) => SHARED_RESPONSE_HEADERS.has(name) || name.startsWith('access-control-');
const isNodeResponseHeader = (name: string) => name === 'connection' || name === 'content-length' || name === 'user-agent';

function safeError(text: string) {
  try {
    const body = JSON.parse(text) as Record<string, unknown>;
    return JSON.stringify({ error: body.error, code: body.code });
  } catch {
    return String(text).slice(0, 160).replace(/oc_client_[A-Za-z0-9_-]+/g, '<client-token>');
  }
}

async function drainStub(server: Server): Promise<any[]> {
  const response = await fetch(server.stub);
  if (!response.ok) return [];
  const value = await response.json();
  return Array.isArray(value) ? value : [];
}

function prepareFixtures(server: Server) {
  const root = server.dir;
  const ensureDir = (relative: string) => mkdirSync(path.join(root, relative), { recursive: true });
  const writeIfMissing = (relative: string, text: string) => {
    const file = path.join(root, relative);
    if (!existsSync(file)) writeFileSync(file, text);
  };
  ensureDir('other');
  writeIfMissing('other/opencode.json', '{}\n');
  ensureDir('project/ключ');
  writeIfMissing('project/ключ/opencode.json', '{}\n');
  ensureDir('project/real');
  writeIfMissing('project/real/opencode.json', '{}\n');
  ensureDir('project/untrusted');
  writeFileSync(path.join(root, 'project/untrusted/opencode.json'), `${JSON.stringify({ plugin: ['./plugin.js'] })}\n`);
  writeFileSync(path.join(root, 'project/untrusted/plugin.js'), 'export const ParityPlugin = async () => ({})\n');
  const link = path.join(root, 'project/link');
  try {
    lstatSync(link);
  } catch {
    symlinkSync('/p/project/real', link, 'dir');
  }
}

async function mintClient(server: Server, body: Record<string, unknown>, what: string) {
  const response = await fetch(`${server.url}/api/client-auth/clients`, {
    method: 'POST',
    headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (response.status !== 201) throw new Error(`${what} token on ${server.name}: ${response.status} ${safeError(text)}`);
  const created = JSON.parse(text) as { token?: unknown };
  if (typeof created.token !== 'string' || !created.token.startsWith('oc_client_')) throw new Error(`${what} token on ${server.name}: no token in answer`);
  return created.token;
}

const warnings: Array<Record<string, unknown>> = [];
const UNAVAILABLE_HUB_TOKEN = `oc_client_${'A'.repeat(43)}`;

async function mintTokens(server: Server): Promise<Tokens> {
  const device = await mintClient(server, { label: 'parity-device', clientKind: 'mobile', dedupeKey: 'parity-device' }, 'device');
  let hub = UNAVAILABLE_HUB_TOKEN;
  try {
    hub = await mintClient(server, { label: 'parity-hub', clientKind: 'hub', hubServerId: HUB_SERVER_ID }, 'hub');
  } catch (error) {
    warnings.push({ server: server.name, what: 'hub token', error: error instanceof Error ? error.message : String(error) });
  }

  return { device, hub };
}

function calmString(text: string, own: Server) {
  let out = text;
  const port = new URL(own.url).port;
  out = out.replaceAll(own.url, '<server>');
  if (port) {
    out = out.replaceAll(`127.0.0.1:${port}`, '<server-host>').replaceAll(`localhost:${port}`, '<server-host>');
  }
  out = out.replace(/\b(?:127\.0\.0\.1|localhost):\d+\b/g, '<upstream-host>');
  out = out.replace(/oc_client_[A-Za-z0-9_-]+/g, '<client-token>');
  return out;
}

function calmValue(value: unknown, own: Server): unknown {
  if (typeof value === 'number') {
    const now = Date.now();
    if (Math.abs(value - now) < 86_400_000) return '<now ms>';
    if (Math.abs(value * 1000 - now) < 86_400_000) return '<now s>';
    return value;
  }
  if (typeof value === 'string') return calmString(value, own);
  if (Array.isArray(value)) return value.map((item) => calmValue(item, own));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const lower = key.toLowerCase();
      if (lower === 'authorization' && typeof item === 'string') {
        out[key] = item ? (/^bearer\s/i.test(item) ? 'Bearer <redacted>' : '<redacted>') : item;
        continue;
      }
      if (lower === 'cookie' && typeof item === 'string') {
        out[key] = item ? '<redacted>' : item;
        continue;
      }
      out[key] = calmValue(item, own);
    }
    return out;
  }
  return value;
}

function normalizeBody(text: string, own: Server): unknown {
  try {
    return cleanEchoBody(calmValue(JSON.parse(text), own));
  } catch {
    return calmString(text, own);
  }
}

function responseHeaders(response: Response, own: Server): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of response.headers) {
    const lower = name.toLowerCase();
    if (QUIET_RESPONSE_HEADERS.has(lower)) continue;
    let text = calmString(value, own);
    if (lower === 'set-cookie' && /(?:^|=\s*)oc_(?:ui|local|tunnel)/i.test(text)) text = '<redacted-cookie>';
    out[lower] = text;
  }
  return out;
}

function isBackgroundRequest(entry: any, item: Case) {
  const method = String(entry?.method ?? '').toUpperCase();
  const rawPath = String(entry?.path ?? '');
  const question = rawPath.indexOf('?');
  const pathname = question >= 0 ? rawPath.slice(0, question) : rawPath;
  const headers = entry?.headers ?? {};
  if (method === 'GET' && pathname === '/api/plugin' && headers['x-opencode-directory'] === '%2Fp%2Fproject' && !headers['origin']) return true;
  if (method === item.method.toUpperCase() && pathname === item.path.split('?')[0]) return false;
  return method === 'GET' && ['/api/session/active', '/api/event', '/api/info', '/api/session', '/api/experimental/automation', '/api/project'].includes(pathname);
}

const NODE_ADDED_HEADERS = new Set(['connection', 'user-agent']);

function cleanNodeHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (NODE_ADDED_HEADERS.has(name)) continue;
    if (name === 'content-length' && value === '0') continue;
    out[name] = value;
  }
  return out;
}

function cleanEchoBody(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (typeof record.method !== 'string' || typeof record.path !== 'string' ||
      typeof record.sha256 !== 'string' || !record.headers || typeof record.headers !== 'object' ||
      Array.isArray(record.headers)) return value;
  const headers: Record<string, string> = {};
  for (const [name, text] of Object.entries(record.headers as Record<string, unknown>)) headers[name] = String(text);
  return { ...record, headers: cleanNodeHeaders(headers) };
}

function normalizeReceived(log: any[], own: Server, item: Case): { received: Received[]; cancelled?: { at: number } } {
  const received: Received[] = [];
  let cancelled: { at: number } | undefined;
  for (const entry of log) {
    if (entry?.cancelled) {
      if (typeof entry.at === 'number') cancelled = { at: entry.at };
      continue;
    }
    if (isBackgroundRequest(entry, item)) continue;
    const rawPath = String(entry?.path ?? '');
    const question = rawPath.indexOf('?');
    const pathname = question >= 0 ? rawPath.slice(0, question) : rawPath;
    const noisy: Record<string, string> = {};
    for (const [key, value] of Object.entries(entry?.headers ?? {})) {
      const lower = key.toLowerCase();
      let item = String(value);
      if (lower === 'authorization') item = item ? (/^bearer\s/i.test(item) ? 'Bearer <redacted>' : '<redacted>') : item;
      else if (lower === 'cookie') item = item ? '<redacted>' : item;
      else item = calmString(item, own);
      noisy[lower] = item;
    }
    const headers = cleanNodeHeaders(noisy);
    received.push({
      method: String(entry?.method ?? ''),
      path: calmString(pathname, own),
      query: calmString(String(entry?.query ?? ''), own),
      headers,
      sha256: String(entry?.sha256 ?? ''),
      length: Number(entry?.length ?? 0),
    });
  }
  return { received, cancelled };
}

function buildHeaders(server: Server, item: Case, tokens: Tokens): [string, string][] {
  const pairs: [string, string][] = [];
  const caseHeaders = item.headers ?? {};
  const hasCase = (name: string) => Object.keys(caseHeaders).some((key) => key.toLowerCase() === name);
  if (!hasCase('accept-encoding')) pairs.push(['accept-encoding', 'identity']);
  if (!hasCase('origin')) pairs.push(['origin', server.url]);
  if (!hasCase('sec-fetch-site')) pairs.push(['sec-fetch-site', 'same-origin']);
  let extraCookie = '';
  let caseAuthorization: string | undefined;
  for (const [key, value] of Object.entries(caseHeaders)) {
    const lower = key.toLowerCase();
    const values = Array.isArray(value) ? value : [value];
    if (lower === 'cookie') {
      extraCookie = extraCookie ? `${extraCookie}; ${values.join('; ')}` : values.join('; ');
      continue;
    }
    if (lower === 'authorization') {
      caseAuthorization = values.join(', ');
      continue;
    }
    for (const one of values) pairs.push([key, String(one)]);
  }
  if (item.who === 'owner') {
    pairs.push(['cookie', extraCookie ? `${server.cookie}; ${extraCookie}` : server.cookie]);
    if (caseAuthorization !== undefined) pairs.push(['authorization', caseAuthorization]);
  } else if (item.who === 'device') {
    pairs.push(['authorization', `Bearer ${tokens.device}`]);
    if (extraCookie) pairs.push(['cookie', extraCookie]);
  } else if (item.who === 'hub') {
    pairs.push(['authorization', `Bearer ${tokens.hub}`]);
    if (extraCookie) pairs.push(['cookie', extraCookie]);
  } else {
    if (extraCookie) pairs.push(['cookie', extraCookie]);
    if (caseAuthorization !== undefined) pairs.push(['authorization', caseAuthorization]);
  }
  return pairs;
}

async function sendCase(server: Server, item: Case, tokens: Tokens): Promise<Side> {
  const startedAt = Date.now();
  const headers = buildHeaders(server, item, tokens);
  const body = item.body === null || item.body === undefined ? undefined : new TextEncoder().encode(item.body);
  const leaveAfterFirst = (item.note ?? '').toLowerCase().includes('leave after first piece');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    if (leaveAfterFirst) {
      const response = await fetch(server.url + item.path, { method: item.method, headers, body, redirect: 'manual', signal: controller.signal });
      const responseHeaderMap = responseHeaders(response, server);
      const reader = response.body?.getReader();
      let first = '';
      let bodyError = false;
      if (reader) {
        try {
          const chunk = await reader.read();
          if (chunk.value) first = new TextDecoder().decode(chunk.value);
        } catch {
          bodyError = true;
        }
      }
      controller.abort();
      try { await reader?.cancel(); } catch { /* gone */ }
      const logs: any[] = [];
      let cancelledAt: number | undefined;
      const deadline = Date.now() + 1600;
      for (;;) {
        logs.push(...await drainStub(server));
        const found = logs.find((entry) => entry?.cancelled && typeof entry.at === 'number');
        if (found) { cancelledAt = found.at; break; }
        if (Date.now() >= deadline) break;
        await Bun.sleep(80);
      }
      const normalized = normalizeReceived(logs, server, item);
      return {
        status: response.status, headers: responseHeaderMap, body: calmValue(first, server), bodyError,
        received: normalized.received, cancelDelayMs: cancelledAt === undefined ? null : cancelledAt - startedAt,
      };
    }
    const response = await fetch(server.url + item.path, { method: item.method, headers, body, redirect: 'manual', signal: controller.signal });
    const responseHeaderMap = responseHeaders(response, server);
    let text = '';
    let bodyError = false;
    try {
      text = await response.text();
    } catch {
      bodyError = true;
    }
    const logs = await drainStub(server);
    const normalized = normalizeReceived(logs, server, item);
    return { status: response.status, headers: responseHeaderMap, body: normalizeBody(text, server), bodyError, received: normalized.received };
  } catch (error) {
    const logs = await drainStub(server).catch(() => []);
    const normalized = normalizeReceived(logs, server, item);
    return {
      status: 0, headers: {}, body: null, bodyError: true, received: normalized.received,
      error: calmString(error instanceof Error ? error.message : String(error), server),
    };
  } finally {
    clearTimeout(timer);
  }
}

function brief(value: unknown, limit = 240) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text === undefined) return 'undefined';
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function compare(body: unknown, item: Case, oldSide: Side, targetSide: Side): { diffs: Diff[]; headerDiffs: HeaderDiff[]; text401: boolean } {
  const diffs: Diff[] = [];
  let text401 = false;
  if (oldSide.status !== targetSide.status) diffs.push({ kind: 'status', old: oldSide.status, now: targetSide.status });
  if (!Bun.deepEquals(oldSide.body, targetSide.body)) {
    if (oldSide.status === 401 && targetSide.status === 401) text401 = true;
    else diffs.push({ kind: 'body', old: oldSide.body, now: targetSide.body });
  }
  if (oldSide.bodyError !== targetSide.bodyError) diffs.push({ kind: 'body-error', old: oldSide.bodyError, now: targetSide.bodyError });
  if (oldSide.status === 0 && targetSide.status === 0 && oldSide.error !== targetSide.error) diffs.push({ kind: 'error', old: oldSide.error, now: targetSide.error });
  if (!Bun.deepEquals(oldSide.received, targetSide.received)) diffs.push({ kind: 'received', old: oldSide.received, now: targetSide.received });
  if ((item.note ?? '').toLowerCase().includes('leave after first piece')) {
    const [a, b] = [oldSide.cancelDelayMs ?? null, targetSide.cancelDelayMs ?? null];
    if ((a === null) !== (b === null)) diffs.push({ kind: 'cancellation', old: a === null ? 'not seen' : `${a} ms`, now: b === null ? 'not seen' : `${b} ms` });
    else if (a !== null && b !== null && Math.abs(a - b) > 500) diffs.push({ kind: 'cancellation', old: `${a} ms`, now: `${b} ms` });
  }
  const headerDiffs: HeaderDiff[] = [];
  for (const name of new Set([...Object.keys(oldSide.headers), ...Object.keys(targetSide.headers)])) {
    if (oldSide.headers[name] !== targetSide.headers[name]) headerDiffs.push({ name, old: oldSide.headers[name], now: targetSide.headers[name] });
  }
  return { diffs, headerDiffs, text401 };
}

function showDiff(diff: Diff) {
  if (diff.kind === 'status') return `status ${String(diff.old)} -> ${String(diff.now)}`;
  if (diff.kind === 'body') return `body old=${brief(diff.old)} now=${brief(diff.now)}`;
  if (diff.kind === 'body-error') return `body broke old=${String(diff.old)} now=${String(diff.now)}`;
  if (diff.kind === 'cancellation') return `cancellation old=${String(diff.old)} now=${String(diff.now)}`;
  if (diff.kind === 'error') return `fetch error old=${brief(diff.old)} now=${brief(diff.now)}`;
  return `received old=${brief(diff.old, 400)} now=${brief(diff.now, 400)}`;
}

const rawCases = readFileSync(casesPath, 'utf8').split('\n').filter((line) => line.trim().length > 0);
const cases: Case[] = rawCases.map((line) => JSON.parse(line) as Case);
if (cases.length === 0) {
  console.log('proxy: 0 cases, nothing compared');
  process.exit(2);
}
const state = JSON.parse(readFileSync(statePath, 'utf8')) as State;
const servers = state.servers ?? [];
if (servers.length < 2) {
  console.log('proxy: fewer than two servers in state, nothing compared');
  process.exit(2);
}
const pairText = pairArg ?? process.env.PROXY_PAIR;
let oldServer: Server | undefined;
let targetServer: Server | undefined;
if (pairText && pairText.includes(',')) {
  const [a, b] = pairText.split(',', 2);
  oldServer = servers.find((server) => server.name === a);
  targetServer = servers.find((server) => server.name === b);
} else {
  oldServer = servers.find((server) => server.name === 'a') ?? servers[0];
  targetServer = servers.find((server) => server.name === 'blood') ?? servers.at(-1);
}
if (!oldServer || !targetServer || oldServer.name === targetServer.name) {
  console.log(`proxy: no old/target pair in state, nothing compared`);
  process.exit(2);
}

for (const server of [oldServer, targetServer]) prepareFixtures(server);
let oldTokens: Tokens;
let targetTokens: Tokens;
try {
  oldTokens = await mintTokens(oldServer);
  targetTokens = await mintTokens(targetServer);
} catch (error) {
  console.error(`proxy: could not sign in: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
for (const warning of warnings) console.error(`proxy: warning: ${warning.server}: ${warning.error}`);

const results: Array<Record<string, unknown>> = [];
const ownHeaders = new Map<string, { name: string; old: string | undefined; now: string | undefined; count: number; example: string }>();
const sharedHeaders = new Map<string, { name: string; old: string | undefined; now: string | undefined; count: number; example: string }>();
let withDifferences = 0;
let behaviorDifferences = 0;
let text401Differences = 0;
let sharedOnly = 0;

for (const [index, item] of cases.entries()) {
  await drainStub(oldServer).catch(() => []);
  await drainStub(targetServer).catch(() => []);
  const oldSide = await sendCase(oldServer, item, oldTokens);
  const targetSide = await sendCase(targetServer, item, targetTokens);
  const { diffs, headerDiffs, text401 } = compare(undefined, item, oldSide, targetSide);
  if (text401) text401Differences += 1;
  const shared = headerDiffs.filter((diff) => isSharedHeader(diff.name));
  const own = headerDiffs.filter((diff) => !isSharedHeader(diff.name) && !isNodeResponseHeader(diff.name));
  const label = `#${index + 1} ${item.method} ${item.path}${item.who === 'owner' ? '' : ` as ${item.who}`}${item.note ? ` (${item.note})` : ''}`;
  const behavior = diffs.length > 0 || own.length > 0;
  if (behavior) behaviorDifferences += 1;
  else if (headerDiffs.length > 0 || text401) sharedOnly += 1;
  for (const group of [
    { map: ownHeaders, list: own },
    { map: sharedHeaders, list: shared },
  ]) {
    for (const diff of group.list) {
      const key = `${diff.name}\0${diff.old ?? '<absent>'}\0${diff.now ?? '<absent>'}`;
      const entry = group.map.get(key);
      if (entry) entry.count += 1;
      else group.map.set(key, { name: diff.name, old: diff.old, now: diff.now, count: 1, example: label });
    }
  }
  if (diffs.length > 0) console.log(`${label} :: ${diffs.map(showDiff).join(' | ')}`);
  if (own.length > 0) console.log(`${label} :: headers ${own.map((diff) => `${diff.name} ${diff.old ?? '<absent>'} -> ${diff.now ?? '<absent>'}`).join('; ')}`);
  if (diffs.length > 0 || own.length > 0) withDifferences += 1;
  results.push({
    index: index + 1, method: item.method, path: item.path, who: item.who, note: item.note ?? '',
    old: oldSide, blood: targetSide, diffs, headerDiffs, ownHeaderDiffs: own, sharedHeaderDiffs: shared, text401,
  });
}

const summarize = (map: typeof ownHeaders) => [...map.values()]
  .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  .map((entry) => ({
    header: entry.name, old: entry.old ?? '<absent>', now: entry.now ?? '<absent>', cases: entry.count, example: entry.example,
  }));
const headerSummary = summarize(ownHeaders);
const sharedHeaderSummary = summarize(sharedHeaders);
if (headerSummary.length > 0) {
  console.log('response header differences (named once):');
  for (const entry of headerSummary) console.log(`  ${entry.header}: ${brief(entry.old, 100)} -> ${brief(entry.now, 100)} (${entry.cases} cases, e.g. ${entry.example})`);
}
if (sharedHeaderSummary.length > 0) {
  console.log('shared response headers, belong to another agent:');
  for (const entry of sharedHeaderSummary) console.log(`  ${entry.header}: ${brief(entry.old, 100)} -> ${brief(entry.now, 100)} (${entry.cases} cases, e.g. ${entry.example})`);
}

const differenceCount = results.filter((result) => (result.diffs as unknown[]).length > 0 || (result.headerDiffs as unknown[]).length > 0).length;
const output = {
  old: oldServer.name, target: targetServer.name, cases: cases.length, compared: results.length,
  casesWithDifferences: withDifferences, behaviorDifferences, text401Differences, sharedOnly,
  differenceCases: differenceCount,
  warnings, headerSummary, sharedHeaderSummary, results,
};
mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(`proxy: compared ${results.length} cases, ${behaviorDifferences} with behavior differences, ${sharedOnly} with only shared/401/Node differences, ${text401Differences} 401 text difference(s), ${headerSummary.length} response header difference(s), ${sharedHeaderSummary.length} shared header difference(s)`);
if (behaviorDifferences > 0) process.exit(1);
process.exit(0);
