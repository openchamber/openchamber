import { Database } from 'bun:sqlite';
import { spawn, type Subprocess } from 'bun';
import { createHmac, randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import { ordinaryFolders } from '../fixtures.ts';
import type { Json } from '../model.ts';
import { startOpenCode, type Control } from './opencode.ts';
import { Timeline, clockLibrary } from './timeline.ts';
import { clockEnv, clockMount, clockShift } from '../clock.ts';
import type { openWorld } from '../world.ts';
import { fieldOf, isDoc, listAt, parse, readControl, readQuestions, type Doc } from './read.ts';

export type World = Record<string, Json>;

export type Role = 'owner' | 'none' | 'wrong cookie' | 'foreign origin' | 'no origin' | 'device' | 'hub' | 'revoked';
export type Ask = { method?: string; path: string; body?: Json; raw?: string; type?: string; as?: Role; headers?: Record<string, string>;
  keep?: Record<string, string>;
  reads?: string[];
  later?: string;
  sign?: (given: { secret: (name: string) => string; body: string; now: number; hmac: (key: string | Buffer, text: string, as?: 'hex' | 'base64') => string }) => Record<string, string>;
  patience?: number;
  till?: string;
  aside?: boolean };
export type Fact = { sent: string; times?: number } | { sql: string } | { asked: string } | { file: string; like: string };
export type Step = Ask
  | { opencode: Control; aside?: boolean }
  | { until: { sent?: string; event?: string; times?: number }; within?: number }
  | { runs: 'quiet'; within?: number; say?: string }
  | { sleep: number; for?: Fact[]; within?: number }
  | { pass: number }
  | { answer: string }
  | { pending: string }
  | { together: Ask[] }
  | { load: Ask[]; meanwhile?: Ask[] }
  | { threads: number }
  | { socket: string; path: string; as?: Role; say?: Json[]; close?: boolean }
  | { stream: string; path: string; as?: Role; close?: boolean }
  | { restart: 'stop' | 'kill'; before?: { file: string; text: string | null }[]; clock?: string }
  | { file: string; text?: string; json?: Json }
  | { clock: string }
  | { put: string; text: string | null }
  | { look: string }
  | { sql: string }
  | { world: World };
export type Scene = { id: string; steps: Step[];
  files?: Record<string, Json>; settings?: Record<string, Json>; chats?: Control[]; env?: Record<string, string>;
  bundled?: boolean;
  racing?: boolean;
  apart?: boolean;
  deaf?: boolean;
  repo?: string[][];
  clock?: string | true;
  brief?: true;
  skip?: string[];
  watch?: string[];
  tables?: string;
  trees?: string[];
  world?: World;
  ready?: Fact[];
  quiet?: string[];
  flows?: true;
  early?: true;
  counted?: true;
  unturned?: true;
  order?: string[] };
export type Took = { at: string; status?: number; headers?: Record<string, string>; body?: Json; files?: Record<string, Json>; missed?: string };
export type Transcript = { scene: string; took: Took[]; events: string[]; queue: string[]; aside: string[]; sent: string[]; marks: string[]; sockets: Record<string, string[]>; reads: string[]; asked?: string[] };

const isNow = (at: number) => Math.abs(at - Date.now()) < 86_400_000 || Math.abs(at - Date.now() + clockShift()) < 600_000;
type Cell = string | number | null | Uint8Array;

process.umask(0o077);
const kit = path.join(homedir(), '.local/share/openchamber-build/linux-x64-v4/sysroot/usr/lib/x86_64-linux-gnu');
const DOOR = `#!/usr/bin/node
const net = require('node:net');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.7.0'); process.exit(0); }
require('node:fs').writeFileSync('/p/tmp/opencode-env.json', JSON.stringify({ env: process.env, args, pid: process.pid }));
const of = (name, other) => { const at = args.indexOf(name); return at < 0 ? other : args[at + 1]; };
const server = net.createServer((near) => {
  const far = net.connect(STUB, '127.0.0.1');
  near.on('error', () => far.destroy()); far.on('error', () => near.destroy());
  near.on('close', () => far.destroy()); far.on('close', () => near.destroy());
  near.pipe(far).pipe(near);
}).listen(Number(of('--port', 0)), of('--hostname', '127.0.0.1'), () => console.log('opencode server listening on http://' + of('--hostname', '127.0.0.1') + ':' + server.address().port));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
`;
export const doorTo = (port: number) => DOOR.replace('\n', "\nimport { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n").replace('STUB', String(port));
const HOST = hostname().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REPO_ENV = { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Scene', GIT_AUTHOR_EMAIL: 'scene@parity.invalid', GIT_COMMITTER_NAME: 'Scene', GIT_COMMITTER_EMAIL: 'scene@parity.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' };
let nextPort = 20_000 + (process.pid % 90) * 100;
const freePort = async (): Promise<number> => {
  const port = nextPort++;
  const free = await new Promise<boolean>((done) => {
    const probe = createServer().once('error', () => done(false)).listen(port, '127.0.0.1', () => probe.close(() => done(true)));
  });
  return free ? port : freePort();
};
const quietHeaders = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'x-powered-by', 'etag']);
const quietFiles = [/\.sqlite(-shm|-wal)?$/, /^logs\//, /^run\//, /^bin\//, /^plugins\//, /^opencode\//, /\.lock(\.\d+)?$/, /\.last-good$/, /\.sock$/, /\.tmp-|\.tmp$/, /^(runtime|openchamber-tools)-bridge/, /^managed-opencode/, /^turns\//, /^leader\.(id|wake)$/, /^server\.json$/,
  /^projects\//, /^message-queue\.blood/, /^control-uncertain\.json$/, /^pinned-context-v1\.json$/, /^dispatch-results\./, /^hub-folders\.blood\.json$/, /^openchamber-(agent-shell|limit)-port\.json$/, /^apns-tokens\.json$/, /^project-identities\.json$/, /^git-credential/, /^git-network-operations\.json$/, /^source-control-audit\.json$/, /^git-worktree-bootstrap\.json$/, /^repository-identities\//, /^opencode-trust/, /^(client-auth|remote-clients|ui-|hub-|push|relay|security|jwt|machine-id|server-id|project-access|trusted|trust)/];

const unnamed = (files: Doc): Doc => {
  const plain: Json = JSON.parse(JSON.stringify(files).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|<uuid \d+>/g, '<some uuid>'));
  return isDoc(plain) ? plain : {};
};

const spans = /^(elapsed|activeMs|nextReviewInMs|idleMs|ageMs|waitedMs|elapsedMs)$/;
export class Names {
  private seen = new Map<string, string>();
  private counts = new Map<string, number>();
  private name(kind: string, value: string) {
    const known = this.seen.get(value);
    if (known) return known;
    const count = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, count);
    this.seen.set(value, `<${kind} ${count}>`);
    return `<${kind} ${count}>`;
  }
  constructor(private given: ReadonlyMap<string, string> = new Map(), private posted: ReadonlyMap<string, string> = new Map(), private timeline?: Timeline, private flows = false) {}
  event(value: string): string {
    for (const [id, name] of this.posted) value = value.replaceAll(`"inboxID":"${id}"`, `"inboxID":"${name}"`);
    return value;
  }
  text(value: string): string {
    if (this.timeline) value = value
      .replace(/(?<=\/worktree\/[0-9a-f]{40}\/|\bopenchamber\/)[a-z]+-[a-z]+(-\d+)?\b/g, '<tree>')
      .replace(/(?<=%2Fworktree%2F[0-9a-f]{40}%2F)[a-z]+-[a-z]+(-\d+)?\b/g, '<tree>')
      .replace(/\bproject-[a-z]+-[a-z]+\b/g, 'project-<tree>')
      .replace(/^(linux:[0-9a-f-]{36}):\d+$/, '$1:<started>');
    if (this.flows) {
      value = value.replace(/\bBun\/\d[\d.]*/g, 'Bun/<version>');
      value = value.replace(/(?<="x-openchamber-sig":")[\w-]+/g, '<signature>').replace(/(?<=workflow-trigger-claims\/[0-9a-f]{24}-)[0-9a-f]{24}/g, '<claim>');
      value = value.replace(/^((?:agent|reply|ask)\(\) #\d+[^]*: )\d+ ms$/, '$1<ms>').replace(/(?<![\w.-])17\d{8}(?![\w.-])/g, '<seconds>').replace(/(?<=\/h\/)[\w-]{43}(?=\/|$)/g, (all) => this.name('relay', all)).replace(/(?<=\/h\/<relay \d+>\/)[\w-]{22}/g, (all) => this.name('hook', all));
      for (const [id, name] of this.seen) if (/^<(secret|hook) /.test(name)) value = value.replaceAll(id, name);
    }
    for (const [id, name] of this.given) value = value.replaceAll(id, name);
    return value
      .replace(/\b(local|repository):[a-z0-9]{1,40}\.(\d+)\b/g, '$1:<run>.$2')
      .replace(new RegExp(`(?<![\\w-])${HOST}(?![\\w-])`, 'g'), '<this computer>')
      .replace(/\n?hint: [^\n]*/g, '')
      .replace(/queued-\d{13}-[a-z0-9]+/g, (all) => this.name('queued', all))
      .replace(/attachment-(\d{13}|queued|<queued)[-a-z0-9 >]*/g, (all) => this.name('attachment', all))
      .replace(/\b(msg|ses|frm|per|evt|prt)_(?!stub|scene)[A-Za-z0-9]{12,}\b/g, (all, kind: string) => this.name(kind, all))
      .replace(/\boc-squad-[0-9a-f]{32}/g, 'oc-squad-<secret>')
      .replace(/\bevt_stub\d+/g, (all) => this.name('event', all))
      .replace(/\blinux:[0-9a-f-]{36}:\d+/g, '<process>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (all) => this.name('uuid', all))
      .replace(/(?<=\/api\/hooks\/)[\w-]{22}/g, (all) => this.name('hook', all))
      .replace(/(?<=workflow-webhook-events\/)[\w-]{16}(?=\.json)/g, (all) => this.name('letter', all))
      .replace(/\b(wf)_[A-Za-z0-9]{16}\b/g, (all, kind: string) => this.name(kind, all))
      .replace(/(?<=\/chats\/)\d{4}-\d\d-\d\d(?=\/)/g, (all) => !this.timeline && [0, 120_000].some((ago) => new Date(Date.now() - ago).toISOString().startsWith(all)) ? '<today>' : all)
      .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, (all) => this.timeline ? this.timeline.iso(all) : (isNow(Date.parse(all)) ? '<now iso>' : all))
      .replace(/(webhook-timestamp\W+)\d+(?=…)/g, '$1<now>')
      .replace(/(?<!\d)1[789]\d{11}(?!\d)/g, (all) => this.timeline ? this.timeline.number(Number(all)) : (isNow(Number(all)) ? '<now>' : all));
  }
  value(value: Json | undefined): Json {
    if (value === undefined) return null;
    if (typeof value === 'number' && this.timeline) { const shown = this.timeline.number(value); return shown === String(value) ? value : shown; }
    if (typeof value === 'number') return isNow(value) ? '<now>' : value;
    if (typeof value === 'string') return this.text(value);
    if (Array.isArray(value)) return value.map((item) => this.value(item));
    if (this.flows && value && typeof value === 'object' && 'key' in value && 'name' in value && 'startedAt' in value && 'endedAt' in value) value = { ...value, startedAt: '<step>', endedAt: '<step>' };
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries('blockedStreak' in value ? { ...value, id: '<goal>' } : value).sort(([x], [y]) => (x < y ? -1 : 1)).map(([key, item]) => [this.text(key), (key === 'durationMs' || key === 'lastDurationMs') && typeof item === 'number' ? '<ms>'
      : this.flows && typeof item === 'string' && /^(secret|ref|deliveryKey|hookId)$/.test(key) && /^[\w-]{16,64}$/.test(item) ? this.name(key === 'hookId' ? 'hook' : key, item)
      : this.flows && key === 'id' && typeof item === 'string' && /^[\w-]{22}$/.test(item) && ('secret' in value || 'accepting' in value) ? this.name('hook', item)
      : this.flows && key === 'id' && typeof item === 'string' && /^[\w-]{16}$/.test(item) && 'payload' in value ? this.name('letter', item)
      : this.timeline && key === 'id' && typeof item === 'string' && this.seen.has(item) ? this.name('id', item)
      : this.timeline && (key === 'directoryIdentity' || ((key === 'pid' || key === 'ownerPID') && typeof item === 'number')) ? `<${key}>`
      : key === 'sizeBytes' && typeof item === 'number' && item > 0 ? '<size>'
      : spans.test(key) && typeof item === 'number' ? `<${Math.round(item / 60_000)} min>` : this.value(item)]));
    return value;
  }
}

const page = (text: string) => text.replace(/<pre>([^<]*?)(<br>[\s\S]*?)?<\/pre>/, (_all, first: string) => `<pre>${first.split('\n')[0].replace(/^SyntaxError: .*$/, 'Bad Request').replace(/^PayloadTooLargeError: .*$/, 'Content Too Large')}</pre>`);
export const show = (ask: Ask) => `${ask.method ?? (ask.body === undefined && ask.raw === undefined ? 'GET' : 'POST')} ${ask.path}${ask.as && ask.as !== 'owner' ? ` as ${ask.as}` : ''}`;

const folders = new Set<string>();
const servers = new Set<Subprocess>();
const gone = (folder: string) => { folders.delete(folder); if (path.basename(folder).startsWith('parity-chat-')) rmSync(folder, { recursive: true, force: true }); };
function folder(name: string) {
  if (!process.listeners('exit').includes(leave)) {
    process.on('exit', leave);
    for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]] as const) process.on(signal, () => process.exit(code));
  }
  const made = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : homedir(), name));
  folders.add(made);
  return made;
}
function leave() {
  for (const server of servers) server.kill('SIGKILL');
  const last = [...folders].filter((item) => !process.env.PARITY_KEEP || path.basename(item).startsWith('parity-chat-package-'));
  for (let n = 0; n < 40 && last.some((item) => existsSync(item)); n += 1) {
    for (const item of last) try { gone(item); } catch { continue; }
    Bun.sleepSync(50);
  }
}

export type Deny = { address: string; reset(): void; read(): string[] };

export async function play(scene: Scene, old: string, binary: string, outside?: { world: Awaited<ReturnType<typeof openWorld>>; number: number }, deny?: Deny): Promise<Transcript> {
  const root = folder('parity-chat-');
  deny?.reset();
  try {
    const result = await playIn(root, scene, old, binary, outside, deny);
    const unknown = [...new Set(deny?.read() ?? [])];
    if (unknown.length > 0) throw new Error(`unknown address ${unknown.join(', ')} is not in the stand world`);
    return result;
  } finally {
    if (process.env.PARITY_KEEP) { folders.delete(root); console.error(`kept ${root}`); } else gone(root);
  }
}

async function playIn(root: string, scene: Scene, old: string, binary: string, outside?: { world: Awaited<ReturnType<typeof openWorld>>; number: number }, deny?: Deny): Promise<Transcript> {
  const born = Date.now();
  let readyAt = born;
  let made = 0;
  for (const part of ['home', 'data', 'project', 'other', 'tmp']) mkdirSync(path.join(root, part), { recursive: true, mode: 0o700 });
  const idOf = (place: string) => `path_${Buffer.from(place).toString('base64url')}`;
  const put = (name: string, content: Json) => {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2), { mode: 0o600 });
    utimesSync(file, new Date(), new Date(born + made++));
  };
  for (const place of ['project', 'other']) put(`${place}/opencode.json`, '{}');
  put('data/settings.json', { projects: ['/p/project', '/p/other'].map((place) => ({ id: idOf(place), path: place, label: place.slice(3), addedAt: 1700000000000 })), activeProjectId: idOf('/p/project'), lastDirectory: '/p/project', ...scene.settings });
  const timeline = typeof scene.clock === 'string' ? new Timeline(scene.clock, path.join(root, 'clock')) : undefined;
  const now = () => Date.now() + (timeline?.shift ?? 0);
  const stub = startOpenCode(['/p/project', '/p/other'], now, scene.order);
  for (const [name, content] of Object.entries(scene.files ?? {})) put(name, typeof content === 'string' ? content : JSON.stringify(content, null, 2).replace(':STUB/', `:${stub.port}/`));
  for (const act of scene.chats ?? []) stub.control(act);
  const door = scene.bundled !== false ? 'bin/opencode-server/serve.mjs' : 'bin/opencode';
  put(door, scene.bundled !== false ? doorTo(stub.port) : DOOR.replace('STUB', String(stub.port)));
  if (scene.repo) for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'First'], ...scene.repo])
    Bun.spawnSync(['/usr/bin/git', ...args], { cwd: path.join(root, 'project'), env: REPO_ENV });
  chmodSync(path.join(root, door), 0o700);
  const names = new Names(stub.given, stub.posted, timeline, scene.flows);
  const password = randomBytes(24).toString('hex');
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const env = Object.fromEntries(Object.entries({
    PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/p/home', LANG: 'C.UTF-8', TZ: 'UTC', TMPDIR: '/p/tmp',
    XDG_CONFIG_HOME: '/p/home/.config', XDG_DATA_HOME: '/p/home/.local/share', XDG_CACHE_HOME: '/p/home/.cache', XDG_STATE_HOME: '/p/home/.local/state',
    OPENCHAMBER_DATA_DIR: '/p/data', OPENCHAMBER_SKIP_ONBOARDING: '1', OPENCODE_BINARY: `/p/${door}`,
    OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', ...scene.env,
  }));
  const offline: string[] = [];
  if (!process.env.PARITY_NET) {
    const resolver = deny?.address ?? '127.53.0.1';
    for (const [name, text] of [['resolv.conf', `nameserver ${resolver}\noptions timeout:1 attempts:1\n`], ['nsswitch.conf', 'passwd: files\ngroup: files\nhosts: files dns\n']] as const) {
      writeFileSync(path.join(root, name), text, { mode: 0o644 });
      offline.push('--ro-bind', path.join(root, name), `/etc/${name}`);
    }
  }
  if (timeline) {
    cpSync(clockLibrary(), path.join(root, 'clock.so'));
    Object.assign(env, { LD_PRELOAD: '/p/clock.so', PARITY_CLOCK: '/p/clock' });
  }
  const clockFile = path.join(root, 'tmp/clock');
  let ahead = 0;
  const setClock = (minutes: number) => { ahead += minutes * 60_000; writeFileSync(clockFile, new Uint8Array(new BigInt64Array([BigInt(clockShift() + ahead)]).buffer), { flag: 'r+' }); stub.ahead(ahead); };
  if (scene.clock === true) {
    writeFileSync(clockFile, new Uint8Array(new BigInt64Array([BigInt(clockShift())]).buffer));
    cpSync(clockLibrary(), path.join(root, 'tmp/clock.so'));
    Object.assign(env, { LD_PRELOAD: '/p/tmp/clock.so', PARITY_CLOCK: '/p/tmp/clock' });
  }
  if (!timeline && scene.clock !== true) Object.assign(env, clockEnv());
  const mounts: string[] = [];
  const launch = (binary: string): string[] => {
    if (!binary) {
      for (const name of Object.keys(env)) if (name === 'LD_LIBRARY_PATH' || name.startsWith('OPENCHAMBER_LOCAL_')) delete env[name];
      env.OPENCHAMBER_UI_PASSWORD = password;
      return ['/usr/bin/node', path.join(old, 'packages/web/build/bin/cli.js'), 'serve', '--foreground', '--host', '127.0.0.1', '--port', String(port)];
    }
    const libexec = path.dirname(realpathSync(binary));
    const place = packageOf(binary);
    mounts.push('--ro-bind', libexec, libexec, '--ro-bind', place, place);
    Object.assign(env, { LD_LIBRARY_PATH: `${place}/libexec/lib:${kit}`, OPENCHAMBER_LOCAL_OPENCODE_BINARY: `/p/${door}`, OPENCHAMBER_LOCAL_PERSISTENT: '1', OPENCHAMBER_LOCAL_CLI_UI: '1',
      OPENCHAMBER_LOCAL_DIRECTORY: '/p/project', OPENCHAMBER_LOCAL_UI_PASSWORD: password, OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'), OPENCHAMBER_LOCAL_DIST: `${place}/dist` });
    return [path.join(place, 'libexec/server'), '--port', String(port)];
  };
  const moved = binary ? process.env.PARITY_MOVED : undefined;
  let command = launch(moved && moved !== 'back' ? '' : binary);
  const world = scene.world ? outside : undefined;
  if (scene.world && !world) throw new Error('This scene needs the stand-in for public services');
  const setWorld = async (answers: World) => { if (world) await fetch(world.world.control(world.number), { method: 'PUT', body: JSON.stringify(answers) }); };
  if (world) { env.NODE_EXTRA_CA_CERTS = world.world.ca; await setWorld(scene.world ?? {}); }
  const asked: string[] = [];
  const everAsked: string[] = [];
  const gatherWorld = async () => { if (world) for (const item of readQuestions(await (await fetch(world.world.control(world.number))).json())) {
    everAsked.push(`${item.method} ${item.url}`);
    asked.push(names.text(clean(`${item.method} ${item.url} ${JSON.stringify(names.value({ headers: Object.fromEntries(Object.entries(item.headers).filter(([name]) => !['user-agent', 'accept', 'content-type', 'cache-control', 'pragma', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'upgrade-insecure-requests'].includes(name))), body: parse(item.body) }))}`))); 
  } };
  let child: Subprocess | undefined;
  let cookie = '';
  const tokens = new Map<Role, string>();
  const gather = { sockets: new Map<string, string[]>(), raw: new Array<string>() };
  const framesOf = (name: string) => {
    const list = gather.sockets.get(name) ?? [];
    gather.sockets.set(name, list);
    return list;
  };
  const open = new Map<string, { close: () => void }>();
  const head = (role: Role) => {
    const out = new Map([['accept-encoding', 'identity']]);
    if (role === 'device' || role === 'hub' || role === 'revoked') out.set('authorization', `Bearer ${tokens.get(role) ?? ''}`);
    else if (role !== 'none') out.set('cookie', role === 'wrong cookie' ? cookie.replace(/=.{8}/g, '=wrongwro') : cookie);
    if (role === 'foreign origin') out.set('origin', 'https://elsewhere.invalid').set('sec-fetch-site', 'cross-site');
    else if (role !== 'no origin') out.set('origin', url).set('sec-fetch-site', 'same-origin');
    return Object.fromEntries(out);
  };
  const clean = (text: string) => text.replaceAll(url, '<server>').replaceAll(`127.0.0.1:${port}`, '<host>').replaceAll(`127.0.0.1:${stub.port}`, '<opencode>').replace(new RegExp(`(?<!\\d)${port}(?!\\d)`, 'g'), '<port>');
  const frame = (text: string, into: (line: string) => void) => {
    const value = parse(clean(text).replace(/"uiToken":"[^"]*"/, '"uiToken":"<token>"').replace(/(openchamber:routing\.decision".*"reason":"(?:routed|low-confidence|unknown-category)".*"ms":)\d+/, '$1"<ms>"'));
    if (isDoc(value)) {
      const payload = value.payload ?? value;
      const type = String(fieldOf(payload, 'type') ?? value.type ?? '');
      if (/heartbeat|^server\.(connected|heartbeat)$|^openchamber:(node|machine)/.test(type) || (scene.quiet ?? []).some((item) => new RegExp(item).test(type))) return;
      const saved = fieldOf(payload, 'properties.changedKeys');
      if (Array.isArray(saved)) saved.sort();
      const { eventId: _e, id: _i, cursor: _c, ...rest } = value;
      if (isDoc(rest.payload) && /^(oc-|evt_)/.test(String(rest.payload.id ?? ''))) { const { id: _p, ...left } = rest.payload; rest.payload = left; }
      into(JSON.stringify(rest));
    } else into(JSON.stringify(value));
  };
  const socket = async (name: string, where: string, role: Role, into: (line: string) => void, say: Json[] = []) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${where}`, { headers: head(role) });
    ws.onmessage = (event) => { frame(String(event.data), into); };
    ws.onclose = (event) => { if (open.get(name)) into(`closed ${event.code} ${event.reason}`); };
    await new Promise<void>((done) => { ws.onopen = () => { for (const item of say) ws.send(JSON.stringify(item)); done(); }; ws.onerror = () => { into('refused'); done(); }; });
    open.set(name, { close: () => { open.delete(name); ws.close(); } });
  };
  const start = async () => {
    ordinaryFolders(root);
    child = spawn(['bwrap', '--die-with-parent', '--unshare-pid', '--tmpfs', '/', '--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc', ...offline, ...['bin', 'sbin', 'lib', 'lib64'].flatMap((name) => ['--symlink', `usr/${name}`, `/${name}`]),
      '--dev', '/dev', '--proc', '/proc', '--dir', '/tmp', '--ro-bind', old, old, ...mounts, ...(world ? world.world.binds(world.number) : []), ...(existsSync(kit) ? ['--ro-bind', kit, kit] : []), ...clockMount(), '--bind', root, '/p', '--chdir', '/p/project', '--clearenv',
      ...Object.entries(env).flatMap(([key, value]) => ['--setenv', key, value]), ...command], { env: { PATH: process.env.PATH ?? '' }, stdout: Bun.file(path.join(root, 'log.txt')), stderr: Bun.file(path.join(root, 'err.txt')) });
    servers.add(child);
    for (let i = 0; i < 400; i += 1) {
      if (child.exitCode !== null) break;
      const login = await fetch(`${url}/auth/session`, { method: 'POST', body: JSON.stringify({ password }), headers: { origin: url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }).catch(() => null);
      if (login?.ok) {
        cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
        for (let wait = 0; wait < 100 && !stub.connected(); wait += 1) await Bun.sleep(50);
        await Bun.sleep(700);
        await socket('main', '/api/global/event/ws', 'owner', (line) => { gather.raw.push(line); });
        return;
      }
      await Bun.sleep(50);
    }
    throw new Error(`${binary ? 'The new' : 'The old'} server did not start:\n${readFileSync(path.join(root, 'log.txt'), 'utf8').slice(-1500)}\n${readFileSync(path.join(root, 'err.txt'), 'utf8').slice(-1500)}`);
  };
  const halt = async (signal: 'SIGTERM' | 'SIGKILL') => {
    for (const item of [...open.values()]) item.close();
    if (!child) return;
    const below = (pid: string) => { try { return readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(' ')[0]!; } catch { return ''; } };
    const server = Number(below(below(String(child.pid))));
    if (server > 1) process.kill(server, signal);
    await Promise.race([child.exited, Bun.sleep(6000)]);
    child.kill('SIGKILL');
    await child.exited;
    servers.delete(child);
  };
  const threads = () => {
    const below = (pid: string) => { try { return readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(' ')[0]!; } catch { return ''; } };
    const line = (pid: string) => { try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { return ''; } };
    const first = below(below(String(child?.pid)));
    const supervised = below(first);
    const server = supervised && line(supervised) === line(first) ? supervised : first;
    return Number(/^Threads:\s+(\d+)/m.exec(readFileSync(`/proc/${server}/status`, 'utf8'))?.[1] ?? 0);
  };
  const mint = async (role: Role) => {
    if (tokens.has(role) || !['device', 'hub', 'revoked'].includes(role)) return;
    const made = await fetch(`${url}/api/client-auth/clients`, { method: 'POST', headers: { ...head('owner'), 'content-type': 'application/json' },
      body: JSON.stringify(role === 'hub' ? { label: 'parity-hub', clientKind: 'hub', hubServerId: 'parity-hub-server-01' } : { label: `parity-${role}`, clientKind: 'mobile', dedupeKey: `parity-${role}` }) });
    const body: Json = parse(await made.text());
    const token = fieldOf(body, 'token');
    if (typeof token !== 'string' || !token) throw new Error(`No ${role} key: ${made.status}`);
    tokens.set(role, token);
    if (role === 'revoked') await (await fetch(`${url}/api/client-auth/clients/${fieldOf(body, 'client.id')}`, { method: 'DELETE', headers: head('owner') })).arrayBuffer();
  };
  const kept = new Map<string, string>();
  const agentToken = () => {
    const given: Json = JSON.parse(readFileSync(path.join(root, 'tmp/opencode-env.json'), 'utf8'));
    return String(fieldOf(given, 'env.OPENCHAMBER_AGENT_TOOL_TOKEN') ?? 'missing');
  };
  const fenceOf = (id: string) => {
    const chat = stub.chats.get(id);
    return String((chat && fieldOf(parse(JSON.stringify(chat)), 'metadata.openchamber.poolFence')) ?? 'missing');
  };
  const fill = (text: string): string => text.replaceAll('"{{now}}"', () => String(now())).replace(/\{\{(\w+)\}\}/g, (_all, name: string) => name === 'agentToken' ? agentToken()
    : name.startsWith('fence_') ? fenceOf(fill(name.slice(6))) : kept.get(name) ?? `missing-${name}`).replace(/ses_stub\d{8}/g, (name) => [...stub.given].find(([, called]) => called === name)?.[0] ?? name);
  const marks = new Map<string, string>();
  let hushed = false;
  const tablesNow = (): [string, Json][] => {
    const file = path.join(root, 'data/openchamber.sqlite');
    if (!scene.tables || !existsSync(file)) return [];
    const wanted = new RegExp(scene.tables);
    let db: Database | undefined;
    try {
      db = new Database(file, { readonly: true });
      const found: [string, Json][] = [];
      for (const { name } of db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()) {
        if (!wanted.test(name)) continue;
        const rows = db.query<Record<string, Cell>, []>(`SELECT * FROM "${name}"`).all().map((row) => names.value(Object.fromEntries(Object.entries(row).map(([key, value]) =>
          [key, value instanceof Uint8Array ? `<${value.length} bytes>` : typeof value === 'string' && /^[[{]/.test(value) ? parse(clean(value)) : value]))));
        if (rows.length > 0) found.push([`table ${name}`, rows]);
      }
      return found;
    } catch { return []; } finally { db?.close(); }
  };
  const going = /^workflow-(runs|trigger-claims|webhook-events)\/|^workflow-triggers\.json$/;
  const filesNow = (settled = true) => {
    const tasks = path.join(root, 'data/projects');
    for (let i = 0; timeline && i < 50 && existsSync(tasks) && readdirSync(tasks).some((name) => name.endsWith('.lock')); i += 1) Bun.sleepSync(20);
    const out: Record<string, Json> = {};
    const now = new Set<string>();
    const watched = (scene.watch ?? []).map((item) => new RegExp(item));
    const walk = (at: string, base = 'data') => {
      if (!existsSync(path.join(root, base, at))) return;
      for (const entry of readdirSync(path.join(root, base, at), { withFileTypes: true })) {
        const name = at ? `${at}/${entry.name}` : entry.name;
        if (entry.isDirectory()) { if (!/^(logs|run|bin|plugins|opencode|managed-opencode)$/.test(name)) walk(name, base); continue; }
        if ((scene.skip ?? []).some((item) => new RegExp(item).test(name))) continue;
        if (!(timeline && name.startsWith('projects')) && quietFiles.some((item) => item.test(name)) && !(watched.some((item) => item.test(name)) && !/\.lock(\.\d+)?$|\.last-good$|\.tmp/.test(name))) continue;
        try {
          const text = readFileSync(path.join(root, base, name), 'utf8');
          const shown = base === 'data' ? name : `${base}/${name}`;
          now.add(shown);
          const mark = `${statSync(path.join(root, base, name)).mode & 0o777} ${text}`;
          if (marks.get(shown) === mark || (!settled && scene.flows && going.test(shown))) continue;
          marks.set(shown, mark);
          out[names.text(shown)] = /^workflow-runs\/[^/]+\.state$/.test(shown) ? '<state>' : scene.flows && shown.startsWith('workflow-trigger-claims/') ? '<when>' : names.value(parse(clean(text)));
        } catch { continue; }
      }
    };
    walk('');
    for (const tree of scene.trees ?? []) walk('', tree);
    for (const [name, rows] of tablesNow()) {
      now.add(name);
      const mark = JSON.stringify(rows);
      if (marks.get(name) === mark) continue;
      marks.set(name, mark);
      out[name] = rows;
    }
    for (const name of [...marks.keys()]) if (!now.has(name) && (settled || !scene.flows || !going.test(name))) { marks.delete(name); out[names.text(name)] = '<removed>'; }
    return hushed ? {} : out;
  };
  const writes = () => stub.log.filter((item) => item.method !== 'GET' && !item.path.startsWith('/api/rpc/'));
  const settle = async (quiet = 90, most = 1500) => {
    let last = '';
    let since = Date.now();
    for (const until = Date.now() + most; Date.now() < until && Date.now() - since < quiet;) {
      const now = `${writes().length} ${gather.raw.length} ${[...gather.sockets.values()].map((list) => list.length).join()}`;
      if (now !== last) { last = now; since = Date.now(); }
      await Bun.sleep(15);
    }
  };
  const ask = async (step: Ask): Promise<Took> => {
    for (const end = Date.now() + 20_000; ;) { const took = await once(step); if (!step.till || Date.now() > end || new RegExp(step.till).test(JSON.stringify(took.body ?? null))) return took; await Bun.sleep(50); }
  };
  const once = async (step: Ask): Promise<Took> => {
    const role = step.as ?? 'owner';
    await mint(role);
    const method = step.method ?? show(step).split(' ')[0] ?? 'GET';
    const body = step.raw !== undefined ? fill(step.raw) : step.body !== undefined ? fill(JSON.stringify(step.body)) : undefined;
    const headers = head(role);
    if (body !== undefined || step.type !== undefined) headers['content-type'] = step.type ?? 'application/json';
    for (const [name, value] of Object.entries(step.headers ?? {})) headers[name] = fill(value);
    if (step.sign) Object.assign(headers, step.sign({ secret: (name) => fill(`{{${name}}}`), body: body ?? '', now: now(), hmac: (key, text, as = 'hex') => createHmac('sha256', key).update(text).digest(as) }));
    const from = stub.log.length;
    try {
      const reply = await fetch(url + fill(step.path), { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(step.patience ?? 20_000) });
      const value = parse(page(clean(await reply.text())));
      for (const [name, at] of Object.entries(step.keep ?? {})) kept.set(name, String(fieldOf(value, at) ?? `missing-${name}`));
      const answer = names.value(value);
      const spoken = Object.fromEntries([...reply.headers].filter(([name]) => !quietHeaders.has(name)).map(([name, item]) => [name, names.text(clean(item))]));
      const took: Took = { at: show(step), status: reply.status, headers: spoken, body: answer };
      if (step.reads) for (const item of stub.log.slice(from)) if (item.method === 'GET' && step.reads.some((start) => item.path.startsWith(start))) reads.push(names.text(`${show(step)}: ${item.path}`));
      return took;
    } catch (error) { return { at: show(step), status: 0, body: error instanceof Error ? error.name : 'undefined' }; }
  };
  const whole = new Map<string, Json>();
  const changed = ({ body, files }: Took): Partial<Took> => {
    const news = (name: string, now: Json): Json => {
      const before = whole.get(name);
      whole.set(name, now);
      if (!isDoc(now) || !isDoc(before)) return now;
      const gone = Object.keys(before).filter((key) => !(key in now));
      const fresh = Object.fromEntries(Object.entries(now).filter(([key, value]) => !Bun.deepEquals(value, before[key])));
      if (gone.length > 0) fresh['<gone>'] = gone;
      return fresh;
    };
    const fields: Partial<Took> = {};
    if (body !== undefined) fields.body = news('answer', body);
    if (files) fields.files = Object.fromEntries(Object.entries(files).map(([name, value]) => [name, news(name, value)]));
    return fields;
  };
  const reads: string[] = [];
  const until = async (facts: Fact[], within: number) => {
    const holds = (fact: Fact) => {
      if ('sent' in fact) { const like = new RegExp(fact.sent); return writes().filter((item) => like.test([...stub.given].reduce((line, [id, name]) => line.replaceAll(id, name), `${item.method} ${item.path} ${JSON.stringify(item.body)}`))).length >= (fact.times ?? 1); }
      if ('asked' in fact) return everAsked.some((line) => new RegExp(fact.asked).test(line));
      if ('file' in fact) { try { return new RegExp(fact.like).test(readFileSync(path.join(root, 'data', fact.file), 'utf8')); } catch { return false; } }
      const file = path.join(root, 'data/openchamber.sqlite');
      if (!existsSync(file)) return false;
      const db = new Database(file, { readonly: true });
      try { return db.query(fact.sql).get() !== null; } catch { return false; } finally { db.close(); }
    };
    for (const end = Date.now() + within; ;) {
      if (facts.some((fact) => 'asked' in fact)) await gatherWorld();
      const open = facts.find((fact) => !holds(fact));
      if (!open) { await settle(300, 5000); return ''; }
      if (Date.now() > end) return `${'sent' in open ? `${open.times ?? 1} x ${open.sent}` : 'sql' in open ? open.sql : 'asked' in open ? open.asked : `${open.file} like ${open.like}`} never came`;
      await Bun.sleep(25);
    }
  };
  const took: Took[] = [];
  const waiting = new Map<string, Promise<Took>>();
  const answered = new Set<string>();
  const plain = (body: Doc): Doc => { const { id, ...rest } = body; return typeof id === 'string' && id.startsWith('ses_scene') ? body : rest; };
  const sent = () => writes().filter((item) => !(timeline && /\/generate\/text$/.test(item.path))).map((item) => `${item.method} ${item.path} ${JSON.stringify(/\/prompt(\?|$)|^\/api\/session$/.test(item.path) && isDoc(item.body) ? plain(item.body) : item.body)}`);
  try {
    await start();
    const begun: Record<string, Json> = {};
    for (let same = 0; same < 4;) {
      await Bun.sleep(100); const fresh = filesNow(); same = Object.keys(fresh).length === 0 ? same + 1 : 0;
      if (scene.early) for (const [name, text] of Object.entries(fresh)) if (name.startsWith('workflow-')) begun[name] = text;
    }
    const late = scene.ready ? await until(scene.ready, 60_000) : '';
    if (late) throw new Error(`The server did not get ready: ${late}`);
    readyAt = Date.now();
    gather.raw.length = 0;
    stub.log.length = 0;
    await gatherWorld();
    if (!scene.early) asked.length = 0;
    let seenSent = 0; let seenEvents = 0;
    for (const step of scene.steps) {
      if ('world' in step) { await gatherWorld(); await setWorld(step.world); continue; }
      if ('path' in step && !('socket' in step) && !('stream' in step)) {
        if (step.later) { const later = step.later; waiting.set(later, ask(step).finally(() => answered.add(later))); await Bun.sleep(60); continue; }
        const one = await ask(step);
        await settle();
        if (!step.aside) { const now = { ...one, files: filesNow(false) }; took.push(scene.brief ? { ...now, ...changed(now) } : now); }
      } else if ('opencode' in step) {
        if (step.opencode.do === 'end') await Bun.sleep(200);
        stub.control(readControl(fill(JSON.stringify(step.opencode)))); if (!step.aside) { await settle(); took.push({ at: `OpenCode: ${step.opencode.do}`, files: filesNow(false) }); } }
      else if ('runs' in step) {
        const folder = path.join(root, 'data/workflow-runs');
        const look = () => {
          let busy = false, all = '';
          for (const name of existsSync(folder) ? readdirSync(folder).sort() : []) {
            if (!name.endsWith('.json')) { busy ||= name.endsWith('.tmp'); continue; }
            let text = '';
            try { text = readFileSync(path.join(folder, name), 'utf8'); } catch { text = ''; }
            const run = parse(text);
            const agents = listAt(run, 'agents');
            const running = fieldOf(run, 'state') === 'running';
            const waits = agents.some((agent) => fieldOf(agent, 'state') === 'running' && fieldOf(agent, 'sessionId')) || listAt(run, 'questions').some((question) => !fieldOf(question, 'answer'));
            const again = String(fieldOf(listAt(run, 'logs').at(-1), 'message') ?? '').startsWith('OpenChamber restarted') && agents.some((agent) => fieldOf(agent, 'state') === 'completed');
            busy ||= !text || running && again || (running && !waits) || fieldOf(run, 'report.delivered') === false;
            all += text;
          }
          return { busy: busy || !!step.say && !new RegExp(step.say).test(all), all };
        };
        let seen = look(), since = Date.now();
        for (const until = Date.now() + (step.within ?? (step.say ? 20_000 : 8000)); Date.now() < until && (seen.busy || Date.now() - since < 500);) {
          await Bun.sleep(50);
          const now = look();
          if (now.all !== seen.all) since = Date.now();
          seen = now;
        }
        took.push({ at: 'the runs are quiet', files: filesNow() });
      }
      else if ('until' in step) {
        const { until } = step;
        const sentLike = until.sent && new RegExp(fill(until.sent)); const eventLike = until.event && new RegExp(fill(until.event));
        const ready = () => {
          if (sentLike) { const at = sent().findIndex((item, i) => i >= seenSent && sentLike.test(item)); if (at < 0) return false; seenSent = at + 1; }
          if (eventLike) { const at = gather.raw.findIndex((item, i) => i >= seenEvents && eventLike.test(item)); if (at < 0) return false; seenEvents = at + 1; }
          return true;
        };
        let missed = '';
        for (let n = 0; n < (until.times ?? 1); n += 1) for (const end = Date.now() + (step.within ?? 6000); !ready();) { if (Date.now() > end) { missed = `${until.sent ?? ''}${until.event ?? ''} never came`; break; } await Bun.sleep(10); }
        await settle();
        const one: Took = { at: `wait for ${until.sent ?? until.event}` };
        if (missed) one.missed = missed;
        one.files = timeline && until.sent ? {} : filesNow(false);
        took.push(one);
      } else if ('pass' in step) { setClock(step.pass); continue; }
      else if ('sleep' in step) { await Bun.sleep(step.sleep); const late = step.for ? await until(step.for, step.within ?? 60_000) : ''; const one: Took = { at: `${step.sleep} ms later` }; if (late) one.missed = late; one.files = Object.fromEntries(Object.entries({ ...begun, ...filesNow() }).filter(([, text]) => !scene.early || text !== '<removed>')); took.push(one); for (const name of Object.keys(begun)) delete begun[name]; }
      else if ('pending' in step) took.push({ at: step.pending, body: answered.has(step.pending) ? 'has its answer' : 'still waits', files: {} });
      else if ('answer' in step) { const one = await waiting.get(step.answer); if (one) { await settle(); took.push({ ...one, files: filesNow() }); } }
      else if ('together' in step) { const all = await Promise.all(step.together.map(ask)); await settle(); took.push(...(scene.racing ? all.map(({ at, status }) => ({ at, status })).sort((a, b) => `${a.at} ${a.status}`.localeCompare(`${b.at} ${b.status}`)) : all), { at: 'after all', files: scene.racing ? unnamed(filesNow()) : filesNow() }); }
      else if ('load' in step) {
        const begun = Date.now();
        const all = step.load.map(ask);
        await Bun.sleep(400);
        const busy = threads();
        for (const one of step.meanwhile ?? []) { const from = Date.now(); const { at, status } = await ask(one); took.push({ at: `meanwhile ${at}`, status }); if (process.env.PARITY_TIME) console.error(`${scene.id}: ${at} ${status} ${Date.now() - from} ms`); }
        const ended = new Map<string, number>();
        for (const { at, status } of await Promise.all(all)) { const line = `${at.replace(/\?limit=\d+/, '')} ${status}`; ended.set(line, (ended.get(line) ?? 0) + 1); }
        for (const [line, count] of [...ended].sort()) took.push({ at: `${count} of ${line}` });
        if (process.env.PARITY_TIME) console.error(`${scene.id}: ${all.length} at once in ${Date.now() - begun} ms, ${busy} threads`);
      } else if ('threads' in step) {
        await Bun.sleep(1000);
        const now = threads();
        if (process.env.PARITY_TIME) console.error(`${scene.id}: ${now} threads`);
        const one: Took = { at: 'threads' };
        if (binary && now > step.threads) one.missed = `${now} threads, and ${step.threads} are the most`;
        took.push(one);
      } else if ('socket' in step) {
        if (step.close) { open.get(step.socket)?.close(); continue; }
        const list = framesOf(step.socket);
        await mint(step.as ?? 'owner');
        await socket(step.socket, fill(step.path), step.as ?? 'owner', (line) => { list.push(line); }, step.say);
        await settle();
      } else if ('stream' in step) {
        if (step.close) { open.get(step.stream)?.close(); continue; }
        const list = framesOf(step.stream);
        await mint(step.as ?? 'owner');
        const stop = new AbortController();
        const reply = await fetch(url + fill(step.path), { headers: { ...head(step.as ?? 'owner'), accept: 'text/event-stream' }, signal: stop.signal });
        took.push({ at: `stream ${step.path}`, status: reply.status, headers: Object.fromEntries([...reply.headers].filter(([name]) => !quietHeaders.has(name))) });
        open.set(step.stream, { close: () => { open.delete(step.stream); stop.abort(); } });
        void (async () => {
          let rest = '';
          const words = new TextDecoder();
          if (!reply.body) return;
          try { for await (const piece of reply.body) { rest += words.decode(piece, { stream: true }); const blocks = rest.split('\n\n'); rest = blocks.pop() ?? ''; for (const block of blocks) for (const line of block.split('\n')) if (line.startsWith('data:')) frame(line.slice(5).trim(), (item) => { list.push(item); }); else if (line.startsWith('event:')) list.push(line); } } catch { return; }
          list.push('ended');
        })();
        await settle();
      } else if ('restart' in step) {
        await halt(step.restart === 'kill' ? 'SIGKILL' : 'SIGTERM');
        command = launch(moved === 'back' ? '' : binary);
        if (step.clock) timeline?.set(step.clock);
        for (const item of step.before ?? []) { const file = path.join(root, 'data', item.file); if (item.text === null) rmSync(file, { force: true }); else writeFileSync(file, item.text, { mode: 0o600 }); }
        await start();
        await settle();
        hushed ||= !!scene.deaf; const now = { at: `restart (${step.restart})`, files: filesNow(false) }; took.push(scene.brief ? { ...now, ...changed(now) } : now);
      } else if ('clock' in step && !('restart' in step)) { timeline?.set(step.clock); took.push({ at: `it is ${step.clock}` }); }
      else if ('put' in step) { if (step.text === null) rmSync(path.join(root, step.put), { force: true }); else put(step.put, step.text); }
      else if ('file' in step) put(`data/${step.file}`, step.json ?? step.text ?? '');
      else if ('sql' in step) { const db = new Database(path.join(root, 'data/openchamber.sqlite')); try { db.exec('PRAGMA busy_timeout=5000'); db.exec(step.sql); } finally { db.close(); } }
      else if ('look' in step) { const file = path.join(root, step.look); took.push({ at: `file ${step.look}`, body: names.value(existsSync(file) ? parse(readFileSync(file, 'utf8')) : '<missing>') }); }
    }
    if (gather.raw.some((line) => line.includes('"phase":"cooldown"'))) await Bun.sleep(2500);
    await settle();
    if (process.env.PARITY_TIME) console.error(`${scene.id}: start ${readyAt - born} ms, scene ${Date.now() - readyAt} ms`);
    await gatherWorld();
    const tidy = (line: string) => JSON.stringify(names.value(parse(names.event(line))));
    const aside = /"type":"(openchamber:session-metadata|openchamber:auto-review\.updated|openchamber:session-assist|session\.metadata\.updated|openchamber:session-todos|openchamber:session-folders-changed|openchamber:session-archived|session.archived|session.unarchived|openchamber:render-later\.updated)"|"phase":"idle"/;
    const ran = /"type":"openchamber:workflow-run"/;
    const runs = (): string[] => {
      const last = new Map<string, string>();
      for (const line of gather.raw.filter((line) => ran.test(line))) {
        const run = fieldOf(parse(line), 'payload.properties.run');
        if (!isDoc(run)) throw new Error(`News of a workflow run without the run: ${line.slice(0, 200)}`);
        const key = JSON.stringify([run.id, run.attempt, run.state]);
        last.delete(key);
        last.set(key, run.state === 'running' ? `{"type":"openchamber:workflow-run","goes on":${key}}` : line);
      }
      return [...last.values()].map(tidy);
    };
    const queued = /"type":"openchamber:(message-queue|extension-waits)/;
    const all = sent().map((line) => { const [method, where, ...rest] = line.split(' '); return names.text(clean(`${method} ${where} ${JSON.stringify(names.value(parse(rest.join(' '))))}`)); });
    const note = /^PATCH \/api\/session\/[^/ ]+ \{"metadata"/;
    const turned = (line: string) => scene.unturned && /"turn":\{|session-assist/.test(line);
    const loose = (lines: string[]) => (scene.order ? lines.map((line) => line.replace(/"msg_stub\d+"/g, '"<inbox>"').replace(/"<event \d+>"/g, '"<event>"')).sort() : lines);
    const story: Transcript = { scene: scene.id, took, events: loose((scene.deaf ? [] : gather.raw).filter((line) => !aside.test(line) && !queued.test(line) && !ran.test(line)).map(tidy)), queue: (scene.deaf ? [] : gather.raw).filter((line) => queued.test(line)).map(tidy).slice(scene.racing ? -1 : 0), aside: (scene.deaf ? [] : gather.raw).filter((line) => aside.test(line) && !turned(line)).map(tidy).concat(scene.deaf ? [] : runs()).sort(), sent: loose(all.filter((line) => !note.test(line))), marks: all.filter((line) => note.test(line) && !turned(line)).sort(),
      sockets: Object.fromEntries([...gather.sockets].map(([name, list]) => [name, list.filter((line) => !(timeline && /"openchamber:(session-assist|workflow-run)"/.test(line))).map((line) => (line.startsWith('{') ? tidy(line) : line))])), reads };
    if (world) story.asked = asked.sort().filter((line, i, all) => scene.counted || !/\/h\/sync |\/graphql /.test(line) || line !== all[i - 1]);
    return story;
  } finally {
    await halt('SIGKILL').catch(() => {});
    stub.stop();
  }
}

const packages = new Map<string, string>();
function packageOf(binary: string) {
  const known = packages.get(binary);
  if (known) return known;
  const beside = path.dirname(realpathSync(binary));
  if (path.basename(beside) !== 'libexec') throw new Error(`put ${binary} into a folder named libexec of its own`);
  const place = folder('parity-chat-package-');
  cpSync(beside, path.join(place, 'libexec'), { recursive: true });
  cpSync(realpathSync(binary), path.join(place, 'libexec/server'));
  mkdirSync(path.join(place, 'dist'));
  writeFileSync(path.join(place, 'dist/index.html'), '<!doctype html><title>parity</title>', { mode: 0o600 });
  packages.set(binary, place);
  return place;
}

