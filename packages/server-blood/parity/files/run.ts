// Plays the scenes of files, terminal and preview on two servers of one stand and compares every step.
//   bun files/run.ts <state.json> <old,new> <result.json> [--only <regexp>] [--show] [--record <cases.jsonl>]
// Answers, files on disk with their modes, frames of sockets and events are compared.
import { clockEnv, clockMount } from '../clock.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Server } from '../stand.ts';
import { fixture, scenes as all, type Ask, type Role, type Scene } from './scenes.ts';
import { ask, Line, Stream, type Reply } from './wire.ts';
import { pagePorts, startPages } from './pages.ts';
import { Recorder } from './record.ts';

const args = process.argv.slice(2);
const flag = (name: string) => { const at = args.indexOf(name); return at < 0 ? undefined : args.splice(at, 2)[1]; };
const only = flag('--only');
const recordTo = flag('--record');
const showAt = args.indexOf('--show');
if (showAt >= 0) args.splice(showAt, 1);
const [statePath, pair, outPath] = args;
if (!statePath || !pair || !outPath) throw new Error('Usage: run.ts <state.json> <old,new> <result.json> [--only <regexp>] [--show]');
const state = JSON.parse(readFileSync(statePath, 'utf8')) as { old: string; servers: Server[] };
const servers = pair.split(',').map((name) => state.servers.find((item) => item.name === name)) as [Server, Server];
if (servers.length !== 2 || servers.some((item) => !item) || servers[0] === servers[1]) throw new Error(`No pair ${pair} in ${statePath}`);
const scenes = all.filter((item) => !only || new RegExp(only).test(item.id) || item.steps.some((step) => 'path' in step && new RegExp(only).test(`${step.method ?? 'GET'} ${step.path}`)));

type Said = Record<string, unknown>;
const quiet = new Set(['date', 'connection', 'keep-alive', 'x-powered-by', 'transfer-encoding', 'content-length']);
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex').slice(0, 16);
const near = (value: number) => Math.abs(value - Date.now()) < 86_400_000;

class Side {
  port: number;
  url: string;
  tokens = new Map<Role, string>();
  kept = new Map<string, string>();
  lines = new Map<string, Line>();
  read = new Map<string, number>();
  streams = new Map<string, Stream>();
  waiting = new Map<string, Promise<Said>>();
  names = new Map<string, string>();
  events: Line | undefined;
  last: Reply | undefined;
  constructor(readonly server: Server, readonly echo: number) { this.url = server.url; this.port = Number(new URL(server.url).port); }
  at(name: string) { return path.join(this.server.dir, name.replace(/^\/p\//, '')); }
  fill(text: string) { return text.replace(/\{\{([\w ]+)\}\}/g, (_all, name: string) => this.kept.get(name) ?? (name === 'echo' ? String(this.echo) : name === 'own port' ? String(this.port) : name === 'closed port' ? '9' : `missing-${name}`)); }
  calm(text: string): string {
    return text.replaceAll(this.url, '<server>').replaceAll(`127.0.0.1:${this.port}`, '<host>').replaceAll(new RegExp(`(?<!\\d)${this.port}(?!\\d)`, 'g'), '<port>').replaceAll(new RegExp(`(?<!\\d)${this.echo}(?!\\d)`, 'g'), '<echo>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => { if (!this.names.has(id)) this.names.set(id, `<id ${this.names.size + 1}>`); return this.names.get(id) as string; })
      .replace(/20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z?/g, '<stamp>')
      .replace(/(?<![\d.])1[789]\d{11}(\.\d+)?(?!\d)/g, (value) => (near(Number(value)) ? '<now>' : value));
  }
  head(role: Role = 'owner'): Record<string, string> {
    const out: Record<string, string> = {};
    if (role === 'device' || role === 'hub' || role === 'revoked') { out.authorization = `Bearer ${this.tokens.get(role) ?? ''}`; return out; }
    if (role !== 'none') out.cookie = role === 'wrong cookie' ? this.server.cookie.replace(/=.{8}/g, '=wrongwro') : this.server.cookie;
    if (role === 'foreign origin') Object.assign(out, { origin: 'https://elsewhere.invalid', 'sec-fetch-site': 'cross-site' });
    else if (role !== 'no origin') Object.assign(out, { origin: this.url, 'sec-fetch-site': 'same-origin' });
    return out;
  }
  async mint() {
    for (const role of ['device', 'hub', 'revoked'] as const) {
      const made = await ask(this.port, 'POST', '/api/client-auth/clients', { ...this.head(), 'content-type': 'application/json' },
        Buffer.from(JSON.stringify(role === 'hub' ? { label: 'parity-hub', clientKind: 'hub', hubServerId: 'parity-hub-server-01' } : { label: `parity-${role}`, clientKind: 'mobile', dedupeKey: `parity-${role}` })));
      const body = JSON.parse(made.body.toString()) as { token?: string; client?: { id?: string } };
      if (!body.token) throw new Error(`No ${role} key from ${this.server.name}: ${made.status}`);
      this.tokens.set(role, body.token);
      if (role === 'revoked') await ask(this.port, 'DELETE', `/api/client-auth/clients/${body.client?.id}`, this.head());
    }
  }
  sh(script: string) {
    const ran = spawnSync('bwrap', ['--die-with-parent', '--cap-drop', 'ALL', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc', ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]),
      '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', ...clockMount(), '--bind', this.server.dir, '/p', '--chdir', '/p/project', '--clearenv', '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/p/tmp', '--setenv', 'LANG', 'C.UTF-8', ...Object.entries(clockEnv()).flatMap(([key, value]) => ['--setenv', key, value]),
      ...['AUTHOR', 'COMMITTER'].flatMap((who) => ['--setenv', `GIT_${who}_NAME`, 'Parity', '--setenv', `GIT_${who}_EMAIL`, 'parity@example.invalid', '--setenv', `GIT_${who}_DATE`, '2026-01-02T03:04:05Z']), '/bin/sh', '-euc', script], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (ran.status !== 0) throw new Error(`The script of a scene failed: ${ran.stderr}`);
    return ran.stdout;
  }
  reset(scene: Scene) {
    for (const part of ['project', 'out']) {
      mkdirSync(this.at(part), { recursive: true });
      for (const name of readdirSync(this.at(part))) { spawnSync('chmod', ['-R', 'u+rwX', path.join(this.at(part), name)]); rmSync(path.join(this.at(part), name), { recursive: true, force: true }); }
    }
    for (const name of ['data/chats', 'data/kept.json', 'home/.cache', 'home/.local', 'home/inside', 'tmp/opencode']) rmSync(this.at(name), { recursive: true, force: true });
    for (const [name, what] of Object.entries({ ...fixture, ...scene.files })) {
      if (what === null) continue;
      const file = this.at(name);
      mkdirSync(name.endsWith('/') ? file : path.dirname(file), { recursive: true, mode: 0o755 });
      if (name.endsWith('/')) chmodSync(file, 0o755);
      else if (typeof what === 'object' && 'link' in what) symlinkSync(what.link, file);
      else { writeFileSync(file, typeof what === 'object' && 'base64' in what ? Buffer.from(what.base64, 'base64') : typeof what === 'object' ? what.make() : what); chmodSync(file, 0o644); }
    }
    for (const [name, mode] of Object.entries(scene.modes ?? {})) chmodSync(this.at(name), mode);
    if (scene.git) this.sh(`git init -q -b main . && git add -A && git commit -qm first`);
    if (scene.sh) this.sh(scene.sh);
  }
  tree(): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (name: string) => {
      const file = this.at(name);
      const stat = lstatSync(file);
      const mode = (stat.mode & 0o7777).toString(8);
      if (stat.isSymbolicLink()) { out[name] = `link ${readlinkSync(file)}`; return; }
      if (stat.isDirectory()) {
        out[name] = `folder ${mode}`;
        let names: string[] = [];
        try { names = readdirSync(file); } catch { return; }
        for (const item of names) if (item !== '.git') walk(`${name}/${item}`);
        return;
      }
      let content: string;
      try { const data = readFileSync(file); content = data.length <= 120 ? JSON.stringify(data.toString('latin1')) : `${data.length} bytes ${sha(data)}`; } catch { content = `${stat.size} unreadable bytes`; }
      out[this.calm(name)] = `file ${mode}${stat.nlink > 1 ? ` ${stat.nlink} names` : ''} ${content}`;
    };
    for (const part of ['project', 'out', 'data/chats', 'data/kept.json', 'home/inside']) try { walk(part); } catch { /* not there */ }
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  told(reply: Reply, step: Ask): Said {
    const headers: Record<string, string> = {};
    const text = reply.body.toString('utf8');
    const calm = this.calm(text);
    for (const [name, value] of Object.entries(reply.headers)) if (!quiet.has(name)) headers[name] = name === 'etag' && (calm !== text || step.loose) ? '<etag>' : this.calm(value);
    if (step.method === 'HEAD') headers['content-length'] = step.loose && reply.headers['content-length'] ? 'given' : reply.headers['content-length'] ?? 'nothing';
    let body: unknown;
    const page = /<pre>([^<\n]*)/.exec(text);
    if (/^<!doctype/i.test(text) && reply.status >= 400 && page) body = `a page: ${page[1]?.replace(/^SyntaxError: .*$/, 'Bad Request')}`;
    else if (!Buffer.from(text).equals(reply.body) || reply.body.length > 20_000) body = `${reply.body.length} bytes ${sha(calm === text ? reply.body : calm)}`;
    else try { body = JSON.parse(calm); } catch { body = calm; }
    for (const [name, field] of Object.entries(step.keep ?? {})) {
      let value: unknown;
      try { value = field.split('.').reduce<unknown>((now, key) => (now as Record<string, unknown> | undefined)?.[key], JSON.parse(text)); } catch { value = undefined; }
      if (value !== undefined) this.kept.set(name, String(value));
    }
    // Everything that listens is on the list, the two servers and their neighbours too.
    if (step.path.startsWith('/api/dev-servers') && reply.status === 200 && text) body = { servers: (JSON.parse(text) as { servers: { port: number }[] }).servers.filter((item) => item.port === this.port || item.port === this.echo || pagePorts.includes(item.port)).map((item) => JSON.parse(JSON.stringify(item).replace(`"port":${this.echo}`, '"port":"<echo>"').replaceAll(String(this.echo), '<echo>')) as unknown) };
    for (const field of step.loose ?? []) body = JSON.parse(JSON.stringify(body, (key, value: unknown) => (key === field && value !== undefined ? `<${typeof value}>` : value))) as unknown;
    if (step.sorted && body && typeof body === 'object') body = JSON.parse(JSON.stringify(body, (_key, value: unknown) => (Array.isArray(value) ? [...value].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) : value))) as unknown;
    return { status: reply.status, headers: Object.fromEntries(Object.entries(headers).sort(([a], [b]) => (a < b ? -1 : 1))), body, ...(reply.cut ? { cut: true } : {}) };
  }
  async asked(step: Ask): Promise<Said> {
    const body = step.raw !== undefined ? Buffer.from(this.fill(step.raw), 'latin1') : step.bytes ? step.bytes() : step.body === undefined ? undefined : Buffer.from(this.fill(JSON.stringify(step.body)));
    const headers = { ...this.head(step.as), ...(body ? { 'content-type': step.type ?? 'application/json' } : step.type ? { 'content-type': step.type } : {}), ...Object.fromEntries(Object.entries(step.headers ?? {}).map(([name, value]) => [name, this.fill(value)])) };
    if (step.type === '') delete headers['content-type'];
    const pieces = step.pieces && body ? Array.from({ length: Math.ceil(body.length / step.pieces) }, (_item, i) => body.subarray(i * (step.pieces as number), (i + 1) * (step.pieces as number))) : undefined;
    const reply = await ask(this.port, step.method ?? (body ? 'POST' : 'GET'), this.fill(step.path), headers, pieces ? undefined : body, { ...(pieces ? { pieces } : {}), ...(step.leave ? { leave: true } : {}), ...(step.stopAfter ? { stopAfter: step.stopAfter } : {}) });
    this.last = reply;
    if (step.leave || step.stopAfter) return { status: step.leave ? 'left' : reply.status };
    return this.told(reply, step);
  }
  // Chunks of output arrive as they like, so neighbours are one piece and counters are only checked to grow.
  heard(name: string): Said[] {
    const line = this.lines.get(name);
    if (!line) return [{ gone: true }];
    const out: Said[] = [];
    const from = this.read.get(name) ?? 0;
    this.read.set(name, line.frames.length);
    for (const frame of line.frames.slice(from)) {
      if (frame.kind === 'end') { out.push({ ended: true }); continue; }
      if (frame.kind === 'close') { out.push({ closed: frame.data.length >= 2 ? frame.data.readUInt16BE(0) : 'no code', why: frame.data.subarray(2).toString() }); continue; }
      if (frame.kind === 'text') { out.push({ text: this.calm(frame.data.toString()) }); continue; }
      const tag = frame.data[0];
      let value: Record<string, unknown>;
      try { value = JSON.parse((tag === 2 ? gunzipSync(frame.data.subarray(1)) : frame.data.subarray(1)).toString()) as Record<string, unknown>; } catch { const last = out.at(-1); const text = frame.data.toString('latin1'); if (last && 'raw' in last) last.raw = `${last.raw}${text}`; else out.push({ raw: text }); continue; }
      const q = value.q;
      if (typeof q === 'number') { value.q = '<count>'; const key = `${name} ${String(value.s)}`; const before = Number(this.kept.get(key) ?? -1); if (value.t !== 'snapshot' && q <= before) value.q = `went back to ${q} after ${before}`; this.kept.set(key, String(q)); }
      if (tag === 2) value.packed = true;
      const last = out.at(-1);
      if (value.t === 'output' && last?.t === 'output' && last.s === value.s && value.q === '<count>') { last.r = `${String(last.r ?? last.d)}${String(value.r ?? value.d)}`; last.d = `${String(last.d)}${String(value.d)}`; continue; }
      out.push(value);
    }
    return out.map((item) => {
      if (item.t === 'output' && item.r === item.d) delete item.r;
      if (typeof item.raw === 'string' && item.raw.length > 300) item.raw = `${item.raw.length} bytes ${sha(item.raw)}`;
      return JSON.parse(this.calm(JSON.stringify(item))) as Said;
    });
  }
  async until(name: string, pattern: string, ms: number) {
    const want = new RegExp(pattern);
    const line = this.lines.get(name);
    for (const end = Date.now() + ms; Date.now() < end;) {
      const text = (line?.frames ?? []).slice(this.read.get(name) ?? 0).map((frame) => {
        if (frame.kind === 'end' || frame.kind === 'close') return frame.kind;
        if (frame.data[0] !== 1 && frame.data[0] !== 2) return frame.data.toString('latin1');
        try { const value = JSON.parse((frame.data[0] === 2 ? gunzipSync(frame.data.subarray(1)) : frame.data.subarray(1)).toString()) as { t?: string; d?: string; history?: string }; return `${value.t === 'output' ? '' : `\n<${value.t}>`}${value.d ?? value.history ?? ''}`; } catch { return ''; }
      }).join('');
      if (want.test(text)) return '';
      await Bun.sleep(10);
    }
    return `${pattern} never came`;
  }
  eventsSince() {
    const line = this.events;
    if (!line) return [];
    const from = this.read.get('events') ?? 0;
    this.read.set('events', line.frames.length);
    return line.frames.slice(from).map((frame) => frame.data.toString()).filter((text) => /openchamber:(terminal|browser|file|folder|fs)/.test(text)).map((text) => { const value = JSON.parse(text) as { payload?: unknown }; return this.calm(JSON.stringify(value.payload ?? value)).replace(/"(id|requestId)":"[^"]*"/g, '"$1":"<id>"'); });
  }
}

const echo = net.createServer((socket) => { socket.on('data', (data) => { if (data.toString() === 'bye') { socket.end('farewell'); return; } if (data.toString() === 'lots') { socket.write(Buffer.alloc(3_000_000, 'x')); return; } socket.write(data.toString('latin1').startsWith('GET ') ? 'HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: 46\r\nconnection: close\r\n\r\n<!doctype html><title>Echo page</title><p>here' : Buffer.concat([Buffer.from('echo:'), data])); }); socket.on('error', () => {}); });
await new Promise<void>((done) => { echo.listen(0, '127.0.0.1', done); });
const echoPort = (echo.address() as net.AddressInfo).port;
const stopPages = await startPages();
const sides = servers.map((server) => new Side(server, echoPort)) as [Side, Side];
await Promise.all(sides.map(async (side) => {
  await side.mint();
  side.events = new Line(side.port, '/api/global/event/ws', side.head());
  await side.events.ready;
  if (!side.events.opened) throw new Error(`${side.server.name} refused the event socket: ${side.events.refused?.status}`);
}));

type Found = { scene: string; step: number; what: string; where: string; old: string; now: string };
const found: Found[] = [];
const seen = new Map<string, { requests: number; answered: number; statuses: Set<number> }>();
const brief = (value: unknown) => { const text = value === undefined ? 'nothing' : JSON.stringify(value); return text.length > 600 ? `${text.slice(0, 600)}…` : text; };
const differ = (where: string, a: unknown, b: unknown, out: { where: string; old: string; now: string }[]) => {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || a.length === (b as unknown[]).length)) {
    const before = out.length;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) differ(`${where}.${key}`, (a as Said)[key], (b as Said)[key], out);
    if (out.length > before) return;
    // Same fields in another order: the text on the wire differs.
    if (/^\.?(answer\.headers|files)/.test(where)) return;
    out.push({ where: `${where} order`, old: brief(a), now: brief(b) });
    return;
  }
  if (typeof a === 'string' && typeof b === 'string' && a.length + b.length > 600) {
    let at = 0;
    while (a[at] === b[at]) at += 1;
    const part = (text: string) => `${text.length} characters, from ${at}: ${JSON.stringify(text.slice(Math.max(0, at - 40), at + 200))}`;
    out.push({ where, old: part(a), now: part(b) });
    return;
  }
  out.push({ where, old: brief(a), now: brief(b) });
};

let steps = 0;
const recorder = recordTo ? new Recorder(sides[0]) : undefined;
const began = performance.now();
for (const scene of scenes) {
  for (const side of sides) { side.kept.clear(); side.names.clear(); side.reset(scene); side.eventsSince(); }
  recorder?.begin(scene);
  let number = 0;
  for (const step of scene.steps) {
    number += 1; steps += 1;
    const took = await Promise.all(sides.map(async (side): Promise<Said> => {
      if ('path' in step) {
        if (step.later) { side.waiting.set(step.later, side.asked(step)); await Bun.sleep(step.pause ?? 30); return {}; }
        return { answer: await side.asked(step) };
      }
      if ('answer' in step) return { answer: await side.waiting.get(step.answer) };
      if ('together' in step) return { answers: await Promise.all(step.together.map((item) => side.asked(item))) };
      if ('sh' in step) { side.sh(step.sh); return {}; }
      if ('sleep' in step) { await Bun.sleep(step.sleep); return {}; }
      if ('stream' in step) {
        const stream = new Stream(side.port, step.to, side.head(step.as));
        side.streams.set(step.stream, stream);
        await stream.ready;
        return { status: stream.status };
      }
      if ('take' in step) {
        const event = await side.streams.get(step.take)?.next(step.type, step.type || step.keep ? 3000 : 300);
        for (const [name, field] of Object.entries(step.keep ?? {})) side.kept.set(name, String(field.split('.').reduce<unknown>((now, key) => (now as Record<string, unknown> | undefined)?.[key], event)));
        return { event: event && JSON.parse(side.calm(JSON.stringify(event, (key, value: unknown) => (['requestId', 'token', 'connectionId', 'preferredConnectionId'].includes(key) && typeof value === 'string' ? [...side.kept].find(([, kept]) => kept === value)?.[0] ?? '<unknown>' : value))).replaceAll(':<now>', ':"<now>"')) as unknown };
      }
      if ('open' in step) {
        const line = new Line(side.port, side.fill(step.to), { ...side.head(step.as), ...step.headers });
        side.lines.set(step.open, line); side.read.set(step.open, 0);
        await line.ready;
        return { opened: line.opened, ...(line.refused ? { refused: { status: line.refused.status, body: side.calm(line.refused.body.toString()), headers: Object.fromEntries(Object.entries(line.refused.headers).filter(([name]) => name !== 'date' && name !== 'connection')) } } : {}) };
      }
      if ('say' in step) {
        const line = side.lines.get(step.say);
        if (step.text !== undefined) line?.send(Buffer.from(side.fill(step.text)), 1);
        else if (step.bytes !== undefined) line?.send(Buffer.from(step.bytes, 'latin1'), 2);
        else for (const frame of step.frames ?? []) line?.send(Buffer.concat([Buffer.from([1]), Buffer.from(side.fill(JSON.stringify(frame)))]), 2);
        return {};
      }
      if ('hear' in step) {
        const missed = step.until ? await side.until(step.hear, step.until, step.ms ?? 8000) : (await Bun.sleep(step.ms ?? 150), '');
        if (step.until) await Bun.sleep(step.more ?? 60);
        const frames = side.heard(step.hear);
        return { frames: step.only ? frames.filter((item) => step.only?.includes(String(item.t))) : frames, ...(missed ? { missed } : {}) };
      }
      side.lines.get(step.shut)?.close(step.rude);
      side.streams.get(step.shut)?.close();
      await Bun.sleep(80);
      return {};
    })) as [Said, Said];
    recorder?.step(step, sides[0].last);
    if ('sh' in step || 'path' in step || 'together' in step || 'answer' in step) {
      const changing = !('path' in step) || !step.leave && (step.method ?? (step.body || step.raw !== undefined || step.bytes ? 'POST' : 'GET')) !== 'GET';
      if (changing) for (const [i, side] of sides.entries()) (took[i] as Said).files = side.tree();
    }
    // The two servers announce a changed terminal list at their own pace.
    await Bun.sleep(scene.id.startsWith('term-') ? 70 : 5);
    for (const [i, side] of sides.entries()) (took[i] as Said).events = 'say' in step ? [] : side.eventsSince();
    const out: { where: string; old: string; now: string }[] = [];
    differ('', took[0], took[1], out);
    const what = 'path' in step ? `${step.method ?? (step.body !== undefined || step.raw !== undefined || step.bytes ? 'POST' : 'GET')} ${step.path}${step.as ? ` as ${step.as}` : ''}${step.body === undefined ? '' : ` ${JSON.stringify(step.body).slice(0, 200)}`}` : JSON.stringify(step).slice(0, 200);
    if ('path' in step && took[0].answer) {
      const key = `${what.split(' ')[0]} ${step.path.split('?')[0]}`;
      const entry = seen.get(key) ?? { requests: 0, answered: 0, statuses: new Set<number>() };
      entry.requests += 1;
      const status = Number((took[0].answer as Said).status);
      entry.statuses.add(status);
      if (status < 400) entry.answered += 1;
      seen.set(key, entry);
    }
    if ('open' in step) {
      const key = `WS ${step.to.split('?')[0]}`;
      const entry = seen.get(key) ?? { requests: 0, answered: 0, statuses: new Set<number>() };
      entry.requests += 1;
      if (took[0].opened) entry.answered += 1;
      entry.statuses.add(took[0].opened ? 101 : Number((took[0].refused as Said | undefined)?.status ?? 0));
      seen.set(key, entry);
    }
    if (showAt >= 0) console.log(`${scene.id} ${number} ${what}\n   ${brief(took[0])}`);
    for (const item of out) found.push({ scene: scene.id, step: number, what, where: item.where.replace(/^\./, ''), old: item.old, now: item.now });
  }
  recorder?.end(scene);
  for (const side of sides) {
    for (const line of side.lines.values()) line.close();
    side.lines.clear();
    for (const stream of side.streams.values()) stream.close();
    side.streams.clear();
    await Promise.allSettled(side.waiting.values()); side.waiting.clear();
    if (scene.steps.some((step) => 'path' in step && step.path.startsWith('/api/terminal'))) await ask(side.port, 'POST', '/api/terminal/force-kill', { ...side.head(), 'content-type': 'application/json' }, Buffer.from('{}'));
  }
  await Bun.sleep(scene.id.startsWith('term-') ? 200 : 5);
}
for (const side of sides) side.events?.close();
echo.close();
stopPages();
mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
if (recordTo) recorder?.save(recordTo);
writeFileSync(outPath, JSON.stringify({ pair, scenes: scenes.length, steps, found, seen: [...seen].map(([at, item]) => ({ at, requests: item.requests, answered: item.answered, statuses: [...item.statuses] })) }, null, 1));
for (const item of found) console.log(`${item.scene} ${item.step} ${item.what}\n   ${item.where}\n   old ${item.old}\n   new ${item.now}`);
console.log(`${scenes.length} scenes, ${steps} steps, ${found.length} differences in ${new Set(found.map((item) => item.scene)).size} scenes, ${((performance.now() - began) / 1000).toFixed(1)} s`);
process.exit(steps === 0 ? 2 : found.length > 0 ? 1 : 0);
