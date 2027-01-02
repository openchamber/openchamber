// Requests, windows, terminals and commands of a person, for the stand of one server.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const PASSWORD = 'one-server-lab';
export type Any = any; // answers of two servers, looked at by field
export const root = path.resolve(process.env.ONE_ROOT ?? '');
export const world = JSON.parse(readFileSync(path.join(root, 'world.json'), 'utf8')) as { model: number; registry: number; relay: string; door: number; site: number; git: number; control: number; pid: number };
export const project = path.join(root, 'work/shop');
export const big = path.join(root, 'work/big');
export const ledger = path.join(root, 'ledger.txt');
export const note = (kind: string, row: object = {}) => {
  const line = JSON.stringify({ at: new Date().toISOString(), kind, ...row });
  appendFileSync(path.join(root, 'drive.jsonl'), `${line}\n`);
  if (!process.env.ONE_QUIET) console.log(line.slice(0, 600));
};
export const fail = (what: string, row: object = {}) => note('FAIL', { what, ...row });
export const check = (ok: unknown, what: string, row: object = {}) => { if (ok) note('ok', { what }); else fail(what, row); return Boolean(ok); };
export const control = async (at: string, body: object = {}): Promise<Any> => (await fetch(`http://127.0.0.1:${world.control}/${at}`, { method: 'POST', body: JSON.stringify(body) })).json();

// Each computer of the stand has its own home and its own installation.
export const prefix = (home: string) => path.join(root, home === 'home' ? 'npm' : `npm-${home}`);
export const environment = (home: string, more: Record<string, string> = {}): Record<string, string> => ({
  HOME: path.join(root, home), PATH: `${prefix(home)}/bin:/usr/bin:/bin`, LANG: 'C.UTF-8', TMPDIR: path.join(root, 'tmp'), SHELL: '/bin/bash', USER: 'exedev', TERM: 'xterm-256color',
  npm_config_registry: `http://127.0.0.1:${world.registry}/`, npm_config_prefix: prefix(home), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false',
  OPENCHAMBER_UPDATE_API_URL: `http://127.0.0.1:${world.registry}/v1/update`, OPENCHAMBER_RELAY_URL: world.relay,
  OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', DO_NOT_TRACK: '1', ...more });
export const command = async (home: string, args: string[], more: Record<string, string> = {}): Promise<{ code: number; out: string; err: string }> => {
  const began = Date.now();
  const done = await control('exec', { args, cwd: project, env: environment(home, more) });
  note('command', { args: args.map((one) => one.replace(PASSWORD, '***')).join(' ').slice(-120), code: done.code, ms: Date.now() - began, out: done.out.slice(-700), err: done.err.slice(-500) });
  return done;
};
export const openchamber = (home: string, ...args: string[]) => command(home, [path.join(prefix(home), 'bin/openchamber'), ...args]);

export type Reply = { status: number; body: Any; text: string; headers: Headers; ms: number };
export class Person {
  cookie = '';
  constructor(public port: number, public token = '') {}
  get base() { return `http://127.0.0.1:${this.port}`; }
  headers(more: Record<string, string> = {}): Record<string, string> { return { origin: this.base, 'sec-fetch-site': 'same-origin', ...(this.token ? { authorization: `Bearer ${this.token}` } : { cookie: this.cookie }), ...more }; }
  async ask(method: string, at: string, body?: unknown, more: Record<string, string> = {}, wait = 60_000): Promise<Reply> {
    const began = performance.now();
    try {
      const raw = body instanceof Uint8Array || typeof body === 'string';
      const init: RequestInit = { method, headers: this.headers({ ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }), ...more }), signal: AbortSignal.timeout(wait) };
      if (body !== undefined) init.body = raw ? body as string : JSON.stringify(body);
      const reply = await fetch(this.base + at, init);
      const text = await reply.text();
      let parsed: Any; try { parsed = JSON.parse(text); } catch { parsed = undefined; }
      return { status: reply.status, body: parsed, text, headers: reply.headers, ms: performance.now() - began };
    } catch (error) { return { status: 0, body: undefined, text: String(error), headers: new Headers(), ms: performance.now() - began }; }
  }
  get = (at: string, more = {}) => this.ask('GET', at, undefined, more);
  post = (at: string, body: unknown = {}, more = {}) => this.ask('POST', at, body, more);
  put = (at: string, body: unknown = {}, more = {}) => this.ask('PUT', at, body, more);
  async signIn(wait = 60_000) {
    for (const end = Date.now() + wait; Date.now() < end; await Bun.sleep(200)) {
      const reply = await fetch(`${this.base}/auth/session`, { method: 'POST', headers: { origin: this.base, 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) }).catch(() => null);
      if (reply?.ok) { this.cookie = reply.headers.getSetCookie().map((one) => one.split(';')[0]).join('; '); return true; }
    }
    return false;
  }
  async ready(wait = 90_000) {
    const began = Date.now();
    for (; Date.now() - began < wait; await Bun.sleep(100)) { const health = await this.ask('GET', '/health', undefined, {}, 5000); if (health.body?.isOpenCodeReady && health.body?.openCodeRunning) return Date.now() - began; }
    return -1;
  }
}
export const until = async <T>(what: () => Promise<T> | T, wait = 60_000, every = 200): Promise<T | null> => {
  for (const end = Date.now() + wait; Date.now() < end; await Bun.sleep(every)) { const now = await what(); if (now) return now; }
  return null;
};

// --- chats ------------------------------------------------------------------------------------------------
export type Step = { tool?: string; args?: object; code?: string; sh?: string; say?: string; parts?: number; ms?: number; hold?: string };
let made = 0;
export const fresh = (kind: string) => `${kind}-${Date.now().toString(36)}${(made += 1).toString(36)}`;
export const program = (id: string, steps: Step[]) => `Lab ${id} @@${Buffer.from(JSON.stringify({ id, steps })).toString('base64url')}@@`;
// Written once by each tool call, so a second line of one name is work done twice.
export const mark = (id: string, more = ''): Step => ({ sh: `echo ${id} >> ${ledger}${more}` });
export const MODEL = { providerID: 'fixture', id: 'local' };
export const newChat = async (who: Person, directory = project, more: object = {}): Promise<string> => {
  const reply = await who.post('/api/session', { location: { directory }, model: MODEL, ...more });
  const id = reply.body?.data?.id ?? reply.body?.id;
  if (!id) fail('new chat', { status: reply.status, text: reply.text.slice(0, 300) });
  return id ?? '';
};
export const prompt = (who: Person, chat: string, text: string) => who.post(`/api/session/${chat}/prompt`, { text });
export const messages = async (who: Person, chat: string): Promise<string> => (await who.get(`/api/session/${chat}/message?limit=200`)).text;
export const ended = (who: Person, chat: string, id: string, wait = 60_000) => until(async () => (await messages(who, chat)).includes(`${id}.end`), wait, 300);
export const count = (text: string, part: string) => text.split(part).length - 1;
export const written = () => existsSync(ledger) ? readFileSync(ledger, 'utf8').split('\n').filter(Boolean) : [];

// --- a window: every event of one stream -------------------------------------------------------------------
export const spread = (list: number[]) => { const sorted = [...list].sort((a, b) => a - b); const at = (part: number) => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] ?? 0) * 10) / 10; return { n: sorted.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) }; };
export class Window {
  late: number[] = []; events = 0; opened = 0; lost = 0; seen = new Map<string, number>(); stopped = false; last = 0; private tail = '';
  private end: () => void = () => {};
  constructor(public who: Person, public at: string, public name: string) { void this.run(); }
  private hear(text: string) {
    this.events += 1; this.last = Date.now();
    for (const found of text.matchAll(/<([\w-]+)\.(\d+)\.(\d{13})>/g)) {
      const key = `${found[1]}.${found[2]}`; const before = this.seen.get(key) ?? 0; this.seen.set(key, before + 1);
      if (!before) this.late.push(Date.now() - Number(found[3]));
    }
  }
  private async run() {
    while (!this.stopped) {
      try { if (this.at.includes('/ws')) await this.socket(); else await this.stream(); } catch { /* opened again below */ }
      if (!this.stopped) { this.lost += 1; await Bun.sleep(500); }
    }
  }
  private socket() {
    return new Promise<void>((done) => {
      const socket = new WebSocket(`ws://127.0.0.1:${this.who.port}${this.at}`, { headers: this.who.headers() } as Any);
      this.end = () => socket.close();
      socket.onopen = () => { this.opened += 1; };
      socket.onmessage = (event) => this.hear(typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data));
      socket.onclose = () => done(); socket.onerror = () => done();
    });
  }
  private async stream() {
    const stop = new AbortController(); this.end = () => stop.abort();
    const reply = await fetch(this.who.base + this.at, { headers: this.who.headers({ accept: 'text/event-stream' }), signal: stop.signal });
    if (!reply.ok || !reply.body) { fail('event stream', { name: this.name, status: reply.status }); await Bun.sleep(2000); return; }
    this.opened += 1;
    const reader = reply.body.getReader(), text = new TextDecoder();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      this.tail += text.decode(part.value, { stream: true });
      const rows = this.tail.split('\n\n'); this.tail = rows.pop() ?? '';
      for (const row of rows) this.hear(row);
    }
  }
  take() { const out = { name: this.name, events: this.events, opened: this.opened, lost: this.lost, late: spread(this.late) }; this.late = []; if (this.seen.size > 20_000) this.seen.clear(); return out; }
  close() { this.stopped = true; this.end(); }
}

// --- a terminal --------------------------------------------------------------------------------------------
export class Terminal {
  text = ''; private socket: WebSocket | null = null; open = false;
  constructor(public who: Person, public id: string, public cwd = project, public query = '') {}
  async create(more: object = {}, headers = {}) { return this.who.post('/api/terminal/create', { cwd: this.cwd, sessionId: this.id, cols: 100, rows: 30, shell: 'bash', ...more }, headers); }
  attach() {
    return new Promise<boolean>((done) => {
      const socket = new WebSocket(`ws://127.0.0.1:${this.who.port}/api/terminal/ws${this.query}`, { headers: this.who.headers() } as Any);
      socket.binaryType = 'arraybuffer'; this.socket = socket;
      socket.onopen = () => { this.open = true; this.say({ t: 'attach', v: 3, s: this.id }); done(true); };
      socket.onmessage = (event) => { const raw = typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data); this.text = (this.text + raw).slice(-200_000); };
      socket.onclose = () => { this.open = false; done(false); }; socket.onerror = () => done(false);
    });
  }
  private say(frame: object) { this.socket?.send(new TextEncoder().encode(`\x01${JSON.stringify(frame)}`)); }
  async echo(word = fresh('t')): Promise<number> {
    const began = performance.now();
    this.say({ t: 'write', v: 3, s: this.id, d: `echo ${word.slice(0, 3)}''${word.slice(3)}\r` });
    return await until(() => this.text.includes(word), 10_000, 2) ? performance.now() - began : -1;
  }
  detach() { this.socket?.close(); }
}

// --- processes of the stand ---------------------------------------------------------------------------------
export type Process = { pid: number; parent: number; home: string; exe: string; args: string; rss: number; threads: number; files: number; opencode: boolean; ticks: number };
export const processes = (): Process[] => {
  const found: Process[] = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const env = readFileSync(`/proc/${name}/environ`, 'utf8');
      const exe = readlinkSync(`/proc/${name}/exe`);
      const home = /(?:^|\0)HOME=([^\0]*)/.exec(env)?.[1] ?? '';
      if (!home.startsWith(`${root}/`) && !exe.startsWith(`${root}/`)) continue;
      const status = readFileSync(`/proc/${name}/status`, 'utf8'), stat = readFileSync(`/proc/${name}/stat`, 'utf8').split(') ')[1]?.split(' ') ?? [];
      const of = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(status)?.[1] ?? 0);
      found.push({ pid: Number(name), parent: of('PPid'), home: path.relative(root, home), exe: exe.replace(root, ''), args: readFileSync(`/proc/${name}/cmdline`, 'utf8').replaceAll('\0', ' ').slice(0, 160), rss: of('VmRSS'), threads: of('Threads'), files: readdirSync(`/proc/${name}/fd`).length,
        opencode: /(?:^|\0)OPENCODE_SERVER_PASSWORD=/.test(env), ticks: Number(stat[11] ?? 0) + Number(stat[12] ?? 0) });
    } catch { /* gone meanwhile */ }
  }
  return found;
};
// Only the server gives this variable, and only to OpenCode, whose commands inherit it.
export const opencodes = (home: string, all = processes()) => { const mine = all.filter((one) => one.home === home && one.opencode && /^OpenCode\s*$|serve\.mjs|opencode\S* serve/.test(one.args)), ids = new Set(mine.map((one) => one.pid)); return mine.filter((one) => !ids.has(one.parent)); };
export const serversOf = (home: string, all = processes()) => all.filter((one) => one.home === home && !one.opencode && (/\/libexec\/server$/.test(one.exe) || /openchamber\/web.*(cli|server)/.test(one.args)));
export const git = (where: string, ...args: string[]) => execFileSync('git', ['-C', where, ...args], { encoding: 'utf8', env: { HOME: path.join(root, 'home'), PATH: '/usr/bin:/bin', GIT_TERMINAL_PROMPT: '0' }, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
export const put = (name: string, text: string) => { mkdirSync(path.dirname(name), { recursive: true }); writeFileSync(name, text); };
export const state = {
  read: (): Any => { try { return JSON.parse(readFileSync(path.join(root, 'state.json'), 'utf8')); } catch { return {}; } },
  save: (more: object) => writeFileSync(path.join(root, 'state.json'), JSON.stringify({ ...state.read(), ...more }, null, 1)),
};
