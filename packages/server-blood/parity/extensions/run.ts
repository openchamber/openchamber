import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { quietHeaders } from '../compare.ts';
import { tokens } from '../fixtures.ts';
import type { Json } from '../model.ts';
import type { Server } from '../stand.ts';
import { scenes, type Scene, type Step } from './scenes.ts';
import { defaultWorldAnswers, gitConfigFor, putWorld, startGitWorld, takeWorldLog } from './world.ts';
import { packageOfZip } from './fixtures.ts';
import { fieldsOf, isFields, listOf, parse, savedOf, serversOf, textOf, type Saved, type Seen } from './read.ts';

process.umask(0o022);
const [statePath = '', target = '', out = '', ...rest] = process.argv.slice(2);
if (!out) throw new Error('Usage: run.ts <state.json> <old|name> <out.json> [--only <regexp>] [--record <cases.jsonl>] [--replay <cases.jsonl>]');
const option = (name: string) => { const at = rest.indexOf(name); return at < 0 ? undefined : rest[at + 1]; };
const only = new RegExp(option('--only') ?? '.');
const servers = serversOf(readFileSync(statePath, 'utf8'));
const replay = option('--replay');
const [old] = servers;
const other = servers.find((server) => server.name === (target === 'old' ? 'b' : target));
if (!old || !other) throw new Error(`No server ${target}`);
const worldOf = (server: Server) => { if (!server.world) throw new Error('Start the stand with --world'); return server.world; };
for (const server of [old, other]) worldOf(server);

const gitWorld = await (await startGitWorld().listen());
const zipFixture = packageOfZip({ id: 'zipguest', name: 'Zip guest' }, { 'text.txt': 'from zip\n' });

const quiet = [
  /^data\/(logs|run|bin|plugins|backups|chats|worktrees|guest-services)\//, /^data\/guest-plugin-secret-bindings\.json$/,
  /^data\/(runtime-bridge|project-identities|projects|session-|sessions|message-|queue|notif|push|update|usage|models|skills-catalog-cache|dispatch|relay|jwt|ui-|remote|client|cloudflare|satellites)/,
  /\.sqlite(-shm|-wal)?$|\.lock(\.\d+)?$|\.last-good$|\.sock$|\.tmp\b/, /^home\/\.(cache|npm|local\/state)\//, /^tmp\//, /^home\/\.claude/,
  /(^|\/)\.git(\/|$)/, /^home\/plugin-key$/,
];
type Entry = { mode: number; text?: string; link?: string };
const look = (root: string, at = '', into = new Map<string, Entry>()) => {
  for (const entry of readdirSync(path.join(root, at), { withFileTypes: true })) {
    const name = at ? `${at}/${entry.name}` : entry.name;
    if (quiet.some((rule) => rule.test(entry.isDirectory() ? `${name}/` : name)) || /^(log|err)\.txt$/.test(name)) continue;
    const full = path.join(root, name);
    try {
      const mode = lstatSync(full).mode & 0o777;
      if (entry.isSymbolicLink()) into.set(name, { mode: 0, link: readlinkSync(full) });
      else if (entry.isDirectory()) { into.set(`${name}/`, { mode }); look(root, name, into); }
      else if (entry.isFile()) into.set(name, { mode, text: readFileSync(full, 'latin1') });
    } catch { continue; }
  }
  return into;
};
const same = (a?: Entry, b?: Entry) => a?.mode === b?.mode && a?.text === b?.text && a?.link === b?.link;
const restore = (root: string, want: Map<string, Entry>) => {
  const now = look(root);
  for (const name of [...now.keys()].reverse()) if (!want.has(name)) rmSync(path.join(root, name), { recursive: true, force: true });
  for (const [name, entry] of want) {
    if (same(now.get(name), entry)) continue;
    const full = path.join(root, name);
    if (name.endsWith('/')) { mkdirSync(full, { recursive: true }); chmodSync(full, entry.mode); continue; }
    rmSync(full, { recursive: true, force: true });
    mkdirSync(path.dirname(full), { recursive: true });
    if (entry.link !== undefined) symlinkSync(entry.link, full);
    else { writeFileSync(full, entry.text ?? '', 'latin1'); chmodSync(full, entry.mode); }
  }
};
const near = (value: number, span = 86_400_000) => Math.abs(value - Date.now()) < span;
const hashed = (text: string) => createHash('sha256').update(text).digest('hex');
const calmText = (text: string, server: Server, exact = false) => {
  const own = text.replaceAll(server.url, '<server>').replaceAll(new URL(server.url).port, '<port>');
  if (own.length > 100_000) return own;
  const said = own
  .replace(/(<script data-openchamber-guest-scrollbar>)[^]*?(<\/script>)/g, '$1<scrollbar>$2')
  .replaceAll(`http://127.0.0.1:${gitWorld.port}`, '<git-url>').replaceAll(String(gitWorld.port), '<git-port>')
  .replaceAll(/[^"\s]*\/opencode-server(?=["/])/g, '<bundled>')
  .replaceAll(/\b\d{4}-\d\d-\d\dT[\d:.]+Z/g, (at) => (near(Date.parse(at)) ? '<now>' : at))
  .replaceAll(/\b1\d{12}(\.\d+)?\b/g, (at) => (near(Number(at), 172_800_000) ? '<now ms>' : at))
  .replaceAll(/"ms":\d+/g, '"ms":<took>')
  .replaceAll(/"mtime":\d+/g, '"mtime":<clock>')
  .replaceAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/g, '<uuid>')
  .replaceAll(/\b\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}\b/g, '<moment>')
  .replaceAll(/"grant":"[A-Za-z0-9_-]{32}"/g, '"grant":"<grant>"')
  .replaceAll(/(\/api\/guest-files\/)[A-Za-z0-9_-]{32}/g, '$1<grant>')
  .replaceAll(/"revision":\d+/g, (at) => (exact ? at : '"revision":<revision>'))
  .replaceAll(/([?&](?:state|code_challenge)=)[A-Za-z0-9_-]+/g, '$1<random>')
  .replaceAll(/(code_verifier=)[^&\s"']+/g, '$1<random>')
  .replaceAll(/(callback_port\\*": ?)(?!45871)\d+/g, '$1<free port>');
  return said;
};

const OWN_FILES = new Set(['data/skills-github-meta.json', 'data/opencode-trust.open', 'data/opencode-trust.open.lock']);
const ownFile = (name: string) => OWN_FILES.has(name) || name === 'data/turns/' || name === 'data/turns' || name.startsWith('data/turns/');
const auth = (server: Server, who: Step['who'] = 'owner') => {
  const own = { origin: server.url, 'sec-fetch-site': 'same-origin' };
  if (who === 'owner') return { ...own, cookie: server.cookie };
  if (who === 'none') return own;
  return { authorization: `Bearer ${who === 'hub' ? tokens.hub : tokens.paired}`, ...own };
};
const ears = new Map<string, { rows: string[]; end: () => void }>();
const listenTo = async (server: Server, kinds: string) => {
  const stop = new AbortController();
  const rows: string[] = [];
  const ear = { rows, end: () => stop.abort() };
  ears.set(server.name, ear);
  const wanted = new RegExp(`"type":"${kinds}"`);
  const stream = await fetch(`${server.url}/api/openchamber/events`, { headers: { ...auth(server), accept: 'text/event-stream' }, signal: stop.signal });
  void (async () => {
    let text = '';
    const decoder = new TextDecoder();
    const reader = stream.body?.getReader();
    for (let chunk = await reader?.read(); chunk?.value; chunk = await reader?.read()) {
      const parts = (text + decoder.decode(chunk.value, { stream: true })).split('\n\n');
      text = parts.pop() ?? '';
      for (const part of parts) if (wanted.test(part)) ear.rows.push(calmText(part.replace(/^data: /, ''), server));
    }
  })().catch(() => {});
  await Bun.sleep(150);
};
const variables = new Map<string, Record<string, string>>();
const variablesOf = (server: Server) => {
  let own = variables.get(server.name);
  if (!own) { own = {}; variables.set(server.name, own); }
  return own;
};
const substitute = (value: string, vars: Record<string, string>) => value.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (match, key: string) => vars[key] ?? match);
const substituteJson = (value: Json, vars: Record<string, string>): Json => {
  if (typeof value === 'string') {
    const single = /^\{\{([A-Za-z0-9_.-]+)\}\}$/.exec(value);
    const raw = vars[single?.[1] ?? ''];
    if (raw !== undefined && /^-?\d+$/.test(raw)) return Number(raw);
    return substitute(value, vars);
  }
  if (Array.isArray(value)) return value.map((item) => substituteJson(item, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substituteJson(item, vars)]));
  return value;
};
const pickFrom = (text: string, expression: string) => {
  const [lookup, fallback] = expression.split('|');
  const [field, query] = (lookup ?? '').split('?');
  let value: Json | undefined;
  try {
    let current: Json | undefined = JSON.parse(text);
    for (const part of (field ?? '').split('.')) {
      if (isFields(current)) current = current[part];
      else if (Array.isArray(current)) current = current[Number(part)];
      else { current = undefined; break; }
    }
    value = current;
  } catch { value = undefined; }
  if (typeof value !== 'string') return fallback;
  if (query) { try { return new URL(value).searchParams.get(query) ?? fallback; } catch { return fallback; } }
  return value;
};
const describe = (entry?: Entry) => (!entry ? '<removed>' : entry.link !== undefined ? `-> ${entry.link}` : `${entry.mode.toString(8)} ${entry.text ?? 'folder'}`);
const sorted = (entry: Entry) => `${entry.mode.toString(8)} ${JSON.stringify(Object.entries(parse(entry.text ?? '') ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)))}`;

const rawRequest = (server: Server, step: Step, vars: Record<string, string>, before: Map<string, Entry>, recorded?: Seen): Promise<{ seen: Seen; rawText: string }> => new Promise((resolve) => {
  const host = new URL(server.url);
  const socket = net.connect(Number(host.port), host.hostname);
  const stepHeaders = Object.fromEntries(Object.entries(step.headers ?? {}).map(([key, value]) => [key.toLowerCase(), substitute(value, vars)]));
  const headers = {
    host: `${host.hostname}:${host.port}`, connection: 'Upgrade', upgrade: 'websocket',
    'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    ...auth(server, step.who), ...stepHeaders,
  };
  let buffer = Buffer.alloc(0);
  let listening = false;
  const wsText = (data: Buffer) => {
    const rows: string[] = [];
    for (let at = 0; at + 2 <= data.length;) {
      const kind = data.readUInt8(at) & 15;
      let size = data.readUInt8(at + 1) & 127;
      at += 2;
      if (size === 126) { size = data.readUInt16BE(at); at += 2; } else if (size === 127) { size = Number(data.readBigUInt64BE(at)); at += 8; }
      const body = data.subarray(at, at + size);
      at += size;
      rows.push(kind === 1 ? body.toString('utf8') : kind === 2 ? `binary ${body.toString('hex')}` : kind === 8 ? `close ${body.length >= 2 ? body.readUInt16BE(0) : ''} ${body.subarray(2)}` : `kind ${kind}`);
    }
    return rows.join('\n');
  };
  const wsFrame = (text: string) => {
    const body = Buffer.from(text);
    const head = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0xfe, body.length >> 8, body.length & 255]);
    return Buffer.concat([head, Buffer.alloc(4), body]);
  };
  const finish = async (status: number, responseHeaders: Record<string, string>, text: string) => {
    socket.destroy();
    await Bun.sleep(status === 101 ? 450 : (step.settle ?? 0));
    const after = look(server.dir);
    const seen: Seen = { status, headers: responseHeaders, text: calmText(text, server), files: {}, sent: [], world: [] };
    for (const [name, entry] of after) if (!ownFile(name) && !same(before.get(name), entry)) seen.files[name] = calmText(describe(entry), server);
    for (const name of before.keys()) if (!after.has(name) && !ownFile(name)) seen.files[name] = '<removed>';
    before.clear(); for (const [name, entry] of after) before.set(name, entry);
    seen.sent = await stubRequests(server, step.target);
    seen.world = await worldRequests(server);
    resolve({ seen, rawText: text });
  };
  const timer = setTimeout(() => void finish(0, {}, 'timeout'), 4000);
  socket.on('connect', () => {
    socket.write(`GET ${substitute(step.target, vars)} HTTP/1.1\r\n${Object.entries(headers).map(([key, value]) => `${key}: ${value}`).join('\r\n')}\r\n\r\n`);
  });
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    const split = buffer.indexOf('\r\n\r\n');
    if (split < 0) return;
    clearTimeout(timer);
    const lines = buffer.subarray(0, split).toString('latin1').split('\r\n');
    const status = Number((lines[0] ?? '').split(' ')[1] ?? 0);
    const responseHeaders: Record<string, string> = {};
    for (const line of lines.slice(1)) {
      const colon = line.indexOf(':');
      if (colon <= 0) continue;
      const name = line.slice(0, colon).trim().toLowerCase();
      if (name in quietHeaders) continue;
      responseHeaders[name] = calmText(line.slice(colon + 1).trim(), server);
    }
    if (status !== 101 || !step.listen) return void finish(status, responseHeaders, '');
    if (listening) return;
    listening = true;
    void (async () => {
      const said = () => wsText(buffer.subarray(split + 4)).split('\n');
      const due = recorded?.text.split('\n') ?? [];
      const picture = due.findIndex((row) => row.startsWith('binary '));
      const reply = due.findIndex((row) => /"type":"(error|resized|clipboard)"/.test(row));
      if (step.say?.length && picture >= 0 && (reply < 0 || picture < reply)) await patiently(`${step.target} first picture`, () => said().some((row) => row.startsWith('binary ')));
      for (const message of step.say ?? []) { await Bun.sleep(150); socket.write(wsFrame(typeof message === 'string' ? message : JSON.stringify(message))); }
      await Bun.sleep(step.listen ?? 0);
      if (due.length > 1) await patiently(`${step.target} said everything`, () => said().length >= due.length);
      await finish(status, responseHeaders, wsText(buffer.subarray(split + 4)));
    })();
  });
  socket.on('error', () => { clearTimeout(timer); void finish(0, {}, 'error'); });
  socket.on('close', () => { clearTimeout(timer); if (buffer.indexOf('\r\n\r\n') < 0) void finish(0, {}, 'closed'); });
});
const stubRequests = async (server: Server, target: string) => {
  const log = listOf(parse(await (await fetch(server.stub)).text())).map((item) => { const row = fieldsOf(item); return { method: textOf(row.method), path: textOf(row.path), body: row.body }; });
  return log.filter((item) => !/^\/api\/(info|health|event|location|plugin|project|session|session\/active|experimental\/automation)(\?|$)/.test(item.path) || item.method !== 'GET')
    .filter((item) => item.method !== 'GET' || !/^\/api\/(model|provider|config|skill|agent)(\/|\?|$)/.test(item.path))
    .map((item) => `${item.method} ${item.path}${item.body ? ` ${item.body}` : ''}`).sort();
};
const worldRequests = async (server: Server) => {
  const log = await takeWorldLog(worldOf(server));
  const port = String(new URL(server.url).port);
  return log.map((item) => `${item.method} ${item.url} ${JSON.stringify(item.headers)} ${item.body}`
    .replaceAll(server.url, '<server>').replaceAll(port, '<port>')
    .replace(/(code_verifier=)[^&\s"]+/g, '$1<random>'));
};
const aged = (file: string, hours?: number) => {
  if (!hours) return;
  const at = Date.now() / 1000 - hours * 3600;
  for (const item of [file, path.dirname(file)]) utimesSync(item, at, at);
};
const crowds: { end: () => void }[] = [];
const PATIENCE = 20_000;
const overdue: string[] = [];
const patiently = async (what: string, done: () => boolean | Promise<boolean>) => {
  const from = performance.now();
  if (await done()) return;
  do await Bun.sleep(50); while (!(await done()) && performance.now() - from < PATIENCE);
  overdue.push(`${what}: ${Math.round(performance.now() - from)} ms`);
};
const ask = async (server: Server, step: Step, before: Map<string, Entry>, recorded?: Seen) => {
  const vars = variablesOf(server);
  if (step.crowd) {
    const { times, step: open } = step.crowd;
    for (let n = 1; n <= times; n += 1) {
      const target = substitute(open.target, { ...vars, n: String(n) });
      if (open.method === 'WS') {
        const at = new URL(server.url);
        const socket = net.connect(Number(at.port), at.hostname);
        const headers = { host: at.host, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...auth(server, open.who) };
        socket.on('error', () => {});
        socket.write(`GET ${target} HTTP/1.1\r\n${Object.entries(headers).map(([key, value]) => `${key}: ${value}\r\n`).join('')}\r\n`);
        crowds.push({ end: () => socket.destroy() });
        continue;
      }
      const stop = new AbortController();
      fetch(server.url + target, { method: open.method, headers: { 'content-type': open.bytes === undefined ? 'application/json' : 'application/octet-stream', ...auth(server, open.who) }, body: open.bytes === undefined ? JSON.stringify(open.body) : Buffer.from(open.bytes, 'base64'), signal: stop.signal }).then((answer) => answer.arrayBuffer()).catch(() => {});
      crowds.push({ end: () => stop.abort() });
    }
    await Bun.sleep(2500);
  }
  if (step.method === 'WS') return rawRequest(server, step, vars, before, recorded);
  const headers = new Map(Object.entries({ 'accept-encoding': 'identity', ...auth(server, step.who) }));
  for (const [key, value] of Object.entries(step.headers ?? {})) headers.set(key, substitute(value, vars));
  const init: RequestInit = { method: step.method, redirect: 'manual', signal: AbortSignal.timeout(30_000) };
  if (step.bytesRepeat) {
    init.body = Buffer.alloc(step.bytesRepeat[1], step.bytesRepeat[2]);
    if (step.contentType === null) headers.delete('content-type');
    else headers.set('content-type', step.contentType ?? 'application/octet-stream');
  } else if (step.bytes !== undefined) {
    init.body = Buffer.from(step.bytes, 'base64');
    if (step.contentType === null) headers.delete('content-type');
    else headers.set('content-type', step.contentType ?? 'application/octet-stream');
  } else if (step.rawRepeat) {
    init.body = step.rawRepeat[0].repeat(step.rawRepeat[1]);
    if (step.contentType === null) headers.delete('content-type');
    else headers.set('content-type', step.contentType ?? 'application/json');
  } else if (step.raw !== undefined || step.body !== undefined) {
    init.body = substitute(step.raw ?? JSON.stringify(substituteJson(step.body ?? null, vars)), vars);
    if (step.contentType === null) headers.delete('content-type');
    else headers.set('content-type', step.contentType ?? 'application/json');
  }
  init.headers = Object.fromEntries(headers);
  let answer = await fetch(server.url + substitute(step.target, vars), init);
  let bytes = Buffer.from(await answer.arrayBuffer());
  if (step.target.endsWith('/service/status') && recorded?.text === '{"status":"ready"}') await patiently(`${step.target} starts`, async () => {
    if (bytes.toString('utf8') !== '{"status":"starting"}') return true;
    answer = await fetch(server.url + substitute(step.target, vars), init);
    bytes = Buffer.from(await answer.arrayBuffer());
    return false;
  });
  const type = answer.headers.get('content-type') ?? '';
  let rawText: string;
  if (type.startsWith('application/octet-stream') || type.startsWith('image/png') || type.startsWith('image/jpeg')) rawText = bytes.length > 4_000_000 ? `base64:${bytes.length} bytes, sha256 ${createHash('sha256').update(bytes).digest('hex')}` : `base64:${bytes.toString('base64')}`;
  else rawText = bytes.toString('utf8');
  for (const [key, expression] of Object.entries(step.keep ?? {})) {
    const value = pickFrom(rawText, expression);
    if (value !== undefined) vars[key] = value;
  }
  if (step.method !== 'GET') await Bun.sleep(step.settle ?? (step.target.includes('/service/') || step.target.includes('/oauth/') ? 120 : 25));
  else if (step.settle) await Bun.sleep(step.settle);
  for (const [name, text] of Object.entries(recorded?.files ?? {})) {
    if (!name.endsWith('/diary.txt') || text === '<removed>') continue;
    const lines = text.split('\n').length;
    await patiently(`${step.target} ${name}`, () => { const entry = look(server.dir).get(name); return entry !== undefined && !same(before.get(name), entry) && calmText(describe(entry), server).split('\n').length >= lines; });
  }
  const after = look(server.dir);
  const seen: Seen = { status: answer.status, headers: {}, text: '', files: {}, sent: [], world: [] };
  for (const [name, value] of answer.headers) if (!(name in quietHeaders)) seen.headers[name] = name === 'etag' ? '<etag>' : calmText(value, server);
  seen.text = rawText.startsWith('base64:') ? rawText : calmText(rawText, server, step.exact);
  for (const [name, entry] of after) if (!ownFile(name) && !same(before.get(name), entry)) seen.files[calmText(name, server)] = calmText(name === 'data/settings.json' ? sorted(entry) : describe(entry), server);
  for (const name of before.keys()) if (!after.has(name) && !ownFile(name)) seen.files[name] = '<removed>';
  for (const folder of step.left ?? []) seen.files[`${folder} holds`] = readdirSync(path.join(server.dir, folder)).filter((name) => /^(openchamber-update-check-|tmp_)|\.keep$/.test(name)).sort().join(' ');
  before.clear(); for (const [name, entry] of after) before.set(name, entry);
  seen.sent = await stubRequests(server, step.target);
  seen.world = await worldRequests(server);
  if (step.heard) seen.heard = ears.get(server.name)?.rows.splice(0) ?? [];
  return { seen, rawText };
};

type Said = Json | undefined;
const told = (value: Said) => (typeof value === 'string' ? value : JSON.stringify(value) ?? 'nothing').slice(0, 900);
type Diff = { scene: string; step: number; request: string; what: string; old: string; now: string };
const inside = (a: Said, b: Said, at: string, add: (what: string, a: Said, b: Said) => void): void => {
  if (Bun.deepEquals(a, b, true)) return;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.forEach((item, i) => inside(item, b[i], `${at}.${i}`, add));
  if (isFields(a) && isFields(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) inside(a[key], b[key], `${at}.${key}`, add);
    return;
  }
  add(at, a, b);
};
const compareSeen = (a: Seen, b: Seen, add: (what: string, old: Said, now: Said) => void) => {
  if (a.status !== b.status) { add('status', `${a.status} ${a.text.slice(0, 300)}`, `${b.status} ${b.text.slice(0, 300)}`); return; }
  const [x, y] = [parse(a.text), parse(b.text)];
  if (x !== undefined && y !== undefined) inside(x, y, 'answer', add);
  else if (a.text !== b.text && !(a.text.startsWith('<!DOCTYPE') && b.text.startsWith('<!DOCTYPE'))) add('answer', a.text.slice(0, 500), b.text.slice(0, 500));
  for (const name of new Set([...Object.keys(a.headers), ...Object.keys(b.headers)])) if (a.headers[name] !== b.headers[name]) add(`header ${name}`, a.headers[name], b.headers[name]);
  for (const name of new Set([...Object.keys(a.files), ...Object.keys(b.files)])) if (a.files[name] !== b.files[name]) add(`file ${name}`, a.files[name], b.files[name]);
  if (a.sent.join('\n') !== b.sent.join('\n')) add('asked OpenCode', a.sent.join(' | '), b.sent.join(' | '));
  if (JSON.stringify(a.heard) !== JSON.stringify(b.heard)) add('heard', a.heard?.join(' | ') ?? '', b.heard?.join(' | ') ?? '');
  if (JSON.stringify(a.world) !== JSON.stringify(b.world)) add('asked the world', JSON.stringify(a.world), JSON.stringify(b.world));
};
const pair = replay ? [other] : [old, other];
const placeless = (text: string) => text.replaceAll(/\/[^\s()<>"']*?\/node_modules\//g, '<modules>/');
const short = (value: string) => (value.length > 4000 ? `${placeless(value).slice(0, 300)} ${hashed(placeless(value))}` : placeless(value));
const shortAll = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, item]) => [key, short(item)]));
const shortSeen = (seen: Seen): Seen => {
  const out: Seen = { status: seen.status, headers: shortAll(seen.headers), text: short(seen.text), files: shortAll(seen.files), sent: seen.sent.map(short), world: seen.world.map(short) };
  if (seen.heard) out.heard = seen.heard.map(short);
  return out;
};
const mark = (step: Step) => createHash('sha256').update(JSON.stringify(step)).digest('hex').slice(0, 8);
const linesOf = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean);
const kept = new Map((replay ? linesOf(replay).map(savedOf) : []).map((row) => [row.id, row.steps]));
await Bun.sleep(300);
const clean = pair.map((server) => ({ dir: server.dir, want: look(server.dir) }));
const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) {
    for (const { dir, want } of clean) restore(dir, want);
    await Bun.sleep(5);
    if (clean.every(({ dir, want }) => {
      const now = look(dir);
      return now.size === want.size && [...want].every(([name, entry]) => same(now.get(name), entry));
    })) return;
  }
};
const settingsOf = (server: Server) => { const file = path.join(server.dir, 'data/settings.json'); return existsSync(file) ? parse(readFileSync(file, 'utf8')) : undefined; };
const diffs: Diff[] = [];
const recorded: { id: string; steps: Saved[] }[] = [];
let asked = 0;
const began = performance.now();
for (const scene of scenes.filter((item: Scene) => only.test(item.id))) {
  if (process.env.PARITY_DEBUG) console.error(`[debug] scene ${scene.id}`);
  const { hear } = scene;
  const settingsBefore = hear ? pair.map(settingsOf) : [];
  if (hear) await Promise.all(pair.map((server) => listenTo(server, hear)));
  await settle();
  gitWorld.reset();
  for (const [repo, files] of Object.entries(scene.repos ?? {})) gitWorld.commit(repo, files);
  const stage = await Promise.all(pair.map(async (server) => {
    for (const [name, value] of Object.entries(scene.files ?? {})) {
      const full = path.join(server.dir, name);
      if (value === null) { rmSync(full, { recursive: true, force: true }); continue; }
      if (name.endsWith('/')) { mkdirSync(full, { recursive: true }); continue; }
      const text = typeof value === 'string' ? value : value.text;
      const mode = typeof value === 'string' ? (name.startsWith('data/') ? 0o600 : undefined) : value.mode;
      mkdirSync(path.dirname(full), { recursive: true });
      const resolved = substitute(text, { gitport: String(gitWorld.port), sshport: String(gitWorld.ssh.port), sshkey: gitWorld.ssh.key, sshuser: gitWorld.ssh.user });
      if (resolved.startsWith('-> ')) { rmSync(full, { force: true }); symlinkSync(resolved.slice(3), full); }
      else writeFileSync(full, resolved, mode === undefined ? {} : { mode });
      if (typeof value !== 'string') aged(full, value.hours);
    }
    await fetch(server.stub, { method: 'PUT', body: JSON.stringify({ 'GET /api/plugin': { body: { location: { directory: '/p/project' }, data: [{ id: 'openchamber' }] } }, 'POST /api/experimental/generate/text': { body: { location: { directory: '/p/project' }, data: { text: ' Said ' } } }, ...scene.opencode }) });
    await putWorld(worldOf(server), { ...defaultWorldAnswers(zipFixture), ...scene.world });
    if (scene.wait) await Bun.sleep(scene.wait);
    await fetch(server.stub);
    await takeWorldLog(worldOf(server));
    return { server, before: look(server.dir) };
  }));
  if (hear) await Promise.all(pair.map(async (server, i) => {
    const rows = ears.get(server.name)?.rows ?? [];
    if (!Bun.deepEquals(settingsBefore[i], settingsOf(server))) await patiently(`${scene.id} news of the reset`, () => rows.some((row) => row.includes('"origin":"external"')));
    rows.splice(0);
  }));
  const play: Saved[] = [];
  for (const [i, step] of scene.steps.entries()) {
    if (process.env.PARITY_DEBUG) console.error(`[debug] ${scene.id} step ${i} ${step.method} ${step.target}`);
    if (step.remote) gitWorld.commit(step.remote.repo, step.remote.files);
    const request = `${step.who && step.who !== 'owner' ? `[${step.who}] ` : ''}${step.method} ${step.target}${step.headers ? ` ${JSON.stringify(step.headers)}` : ''}${step.raw !== undefined ? ` raw ${step.raw.slice(0, 120)}` : step.bytes !== undefined ? ` bytes ${step.bytes.length}` : step.body !== undefined ? ` ${JSON.stringify(step.body).slice(0, 300)}` : ''}`;
    asked += 1;
    try {
      if (step.write || step.events) await Promise.all(pair.map(async (server) => {
        for (const [name, value] of Object.entries(step.write ?? {})) {
          writeFileSync(path.join(server.dir, name), typeof value === 'string' ? value : value.text);
          if (typeof value !== 'string') aged(path.join(server.dir, name), value.hours);
        }
        if (step.events) await fetch(`${server.stub}/events`, { method: 'POST', body: JSON.stringify(step.events) });
        await Bun.sleep(step.write ? 1500 : 50);
      }));
      const saved = kept.get(scene.id)?.[i];
      const seen = (await Promise.all(stage.map(({ server, before }) => ask(server, step, before, replay ? saved?.seen : undefined)))).map((result) => result.seen);
      if (scene.ownOnly) for (const item of seen) item.sent = [];
      if (replay && saved?.mark !== mark(step)) throw new Error('The scene changed since it was recorded');
      for (const item of seen) { const left = Number(item.headers['retry-after']); if (left >= 50 && left <= 60) item.headers['retry-after'] = '<under a minute>'; }
      const [first, second] = seen;
      const a = saved ? shortSeen(saved.seen) : first;
      const b = saved && first ? shortSeen(first) : second;
      if (!first || !a || !b) throw new Error('A server gave no answer to compare');
      compareSeen(a, b, (what, x, y) => diffs.push({ scene: scene.id, step: i, request: request.slice(0, 500), what, old: told(x), now: told(y) }));
      play.push({ mark: mark(step), seen: shortSeen(first) });
    } catch (error) { diffs.push({ scene: scene.id, step: i, request, what: 'no answer', old: '', now: String(error) }); }
  }
  for (const open of crowds.splice(0)) open.end();
  for (const ear of ears.values()) ear.end();
  ears.clear();
  recorded.push({ id: scene.id, steps: play });
}
await settle();
gitWorld.stop();
writeFileSync(out, JSON.stringify(diffs, null, 1));
const record = option('--record');
if (record) {
  const kept = new Map((existsSync(record) ? linesOf(record) : []).map((line) => [savedOf(line).id, line]));
  for (const item of recorded) kept.set(item.id, JSON.stringify(item));
  writeFileSync(record, scenes.flatMap((item) => kept.get(item.id) ?? []).join('\n') + '\n');
}
const wrong = new Set(diffs.map((diff) => diff.scene));
console.log(`${asked} requests in ${scenes.filter((item) => only.test(item.id)).length} scenes, ${diffs.length} differences in ${wrong.size} scenes, ${Math.round(performance.now() - began)} ms`);
for (const line of overdue) console.log(`  waited longer: ${line}`);
const brief = (value: string, from: number) => JSON.stringify(value.slice(Math.max(0, from - 40), from + 120));
for (const row of diffs.slice(0, 20)) {
  const [was, now] = [row.old, row.now];
  let from = 0;
  while (from < was.length && was[from] === now[from]) from++;
  console.log(`  ${row.scene} ${row.step} ${row.request.slice(0, 110)} | ${row.what}\n    old ${brief(was, from)}\n    now ${brief(now, from)}`);
}
process.exit(asked === 0 ? 2 : diffs.length > 0 ? 1 : 0);
