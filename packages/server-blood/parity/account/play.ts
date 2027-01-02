// One chain of scenes on one pair of computers, with the account service both of them talk to.
// It runs in a network of its own, because the address of the service is fixed.
//   unshare -rn sh -c 'ip link set lo up; bun account/play.ts <chain> <kind-kind> <old checkout> <blood binary> <out.json>'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { hubIdentity, peerIdentity, startRelay, startServer, stopAll, type Server } from '../machines/world.ts';
import { PASSWORD } from '../fixtures.ts';
import type { Json } from '../model.ts';
import { API, startService, type Logged, type Service } from './service.ts';
import { openCore, type Core } from './core.ts';
import { startOutside, type Outside } from './outside.ts';
import { chains } from './scenes.ts';

export type Asked = { method: string; target: string; who: string; status: number };
export type Record = { step: string; value: Json; asked?: Asked };
type Ask = { body?: Json; raw?: string; who?: 'owner' | 'none' | string; headers?: { [key: string]: string }; timeout?: number };
export type Answer = { status: number; headers: { [key: string]: string }; body: any; text: string };
export type Kind = 'old' | 'blood';
const quiet = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'x-powered-by', 'etag', 'vary']);
type Options = { old: string; blood: string; binds: string[] };
const BASE = '/api/openchamber-account';

// What OpenCode keeps about sign-ins to providers. Keys reach a server only through it.
type Credential = { id: string; integrationID: string; label: string; active: boolean; value: Json };
const openCode = () => {
  const list: Credential[] = [];
  let made = 0;
  const reply = (value: unknown, status = 200) => Response.json(value, { status });
  return {
    list,
    add(integrationID: string, value: Json, label = 'API key') { made += 1; const item = { id: `cred_invented${made}`, integrationID, label, active: true, value }; list.push(item); return item; },
    answer: (method: string, at: string, body: string): Response | undefined => {
      if (at === '/api/credential' && method === 'GET') return reply({ data: list });
      if (at === '/api/credential' && method === 'POST') {
        const input = JSON.parse(body) as { id?: string; integrationID: string; label?: string; value: Json; activate?: boolean };
        made += 1;
        if (input.activate !== false) for (const item of list) if (item.integrationID === input.integrationID) item.active = false;
        const item = { id: input.id ?? `cred_made${made}`, integrationID: input.integrationID, label: input.label ?? 'API key', active: input.activate !== false, value: input.value };
        list.push(item);
        return reply({ data: item });
      }
      const id = /^\/api\/credential\/([^/]+)$/.exec(at)?.[1];
      if (id && method === 'DELETE') { const found = list.findIndex((item) => item.id === id); if (found >= 0) list.splice(found, 1); return new Response(null, { status: 204 }); }
      return undefined;
    },
  };
};
export type Machine = { server: Server; kind: Kind; code: ReturnType<typeof openCode>; events: Json[]; from: number; listening: AbortController };

// The old checkout and this one: a release must not show as a difference.
const versions = new Set([path.join(process.argv[2] ?? '.', 'package.json'), path.join(import.meta.dir, '../../../../package.json')].filter(existsSync).map((file) => JSON.parse(readFileSync(file, 'utf8')).version as string));

export class Play {
  records: Record[] = [];
  private names = new Map<string, string>();
  private seen = 0;
  private lastTold = new Map<Machine, string>();
  private scene = '';
  constructor(readonly a: Machine, readonly b: Machine, readonly service: Service, readonly core: Core, readonly outside: Outside, readonly options: Options) {}

  begin(scene: string) { this.scene = scene; this.seen = this.service.log.length; for (const at of [this.a, this.b]) at.from = at.events.length; }
  private name(kind: string, value: string) {
    let found = this.names.get(value);
    if (!found) { found = `<${kind} ${[...this.names.values()].filter((item) => item.startsWith(`<${kind} `)).length + 1}>`; this.names.set(value, found); }
    return found;
  }
  // Keys, codes and sealed bytes are random. The same value keeps its name, so a mixed up one still shows.
  // Names are given in the order of sorted fields: two servers may write the same object in another order.
  calm(value: Json, key = ''): Json {
    // A sealed object is a few bytes longer or shorter by what its random ids compress to.
    if (key === 'size' && typeof value === 'number') return `<about ${Math.round(value / 64) * 64}>`;
    if (typeof value === 'number') return Math.abs(value - Date.now()) < 8 * 86_400_000 || Math.abs(value * 1000 - Date.now()) < 8 * 86_400_000 ? '<now>' : value;
    if (typeof value === 'string') {
      if (['signature', 'sig', 'tag', 'enrolNonce', 'wrap', 'recoveryWrap', 'recoveryBox', 'keyring', 'selfWrap', 'hashKey', 'lanSig', 'nonce', 'secret', 'codeKey', 'commitId', 'bytes', 'admission', 'recoveryAdmissionHash', 'commit', 'digest', 'd'].includes(key) && /^[\w-]{8,}$/.test(value)) return `<${key} ${value.length > 1000 ? 'long' : value.length}>`;
      if (key === 'token' && /^[\w-]{43}$/.test(value)) return '<token>';
      if ((key === 'x' || key === 'y') && value.length === 43) return `<${key}>`;
      if (['match', 'check', 'choices'].includes(key) && /^\d{6}$/.test(value)) return '<six digits>';
      let text = value;
      for (const [own, name] of [[this.a.server.url, '<a>'], [this.b.server.url, '<b>'], [this.a.server.serverId, '<a id>'], [this.b.server.serverId, '<b id>'], [API, '<service>'], [PASSWORD, '<password>']] as const) text = text.replaceAll(own, name);
      if (key === 'notesTodosStore') return text.replace(/local:\w+/, 'local:<store>');
      text = text.replaceAll(os.hostname(), '<computer>').replace(/(?<=OpenChamber\/)\d+\.\d+\.\d+/g, '<version>');
      if (/version$/i.test(key) && versions.has(text)) return '<version>';
      return text.replace(/ssh_candidate_\w+/g, 'ssh_candidate_<id>').replace(/SHA256:[\w+/]{43}/g, (found) => this.name('fingerprint', found)).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<now>')
        .replace(/\b1[789]\d{11}\b/g, '<now>').replace(/openchamber-export-\d{4}-\d\d-\d\d/g, 'openchamber-export-<day>')
        // Express prints its own stack there, with paths on the disk.
        .replace(/<pre>[\s\S]*<\/pre>/g, '<pre><an error page></pre>')
        .replace(/oc_ui_session_\d+=[^;]*/g, 'oc_ui_session=<session>')
        .replace(/OCK1(-[0-9A-Z]{4,5})+|(?:[0-9A-Z]{4,5}-){6,}[0-9A-Z]{1,5}/g, (found) => this.name('kit', found))
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (found) => this.name('uuid', found))
        .replace(/\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/g, (found) => this.name('code', found))
        .replace(/\b[0-9A-HJKMNP-TV-Z]{12}\b/g, (found) => this.name('code', `${found.slice(0, 4)}-${found.slice(4, 8)}-${found.slice(8)}`))
        .replace(/(?<![\w-])(?=[\w-]*[A-Z])(?=[\w-]*[a-z])[\w-]{20,}(?![\w-])/g, (found) => (/^(device|cred|oc)[-_]/.test(found) || found.startsWith('OpenChamber') || /^[a-z]+([A-Z][a-z]+)+$/.test(found) ? found : this.name('value', found)))
        .replace(/\b[0-9a-f]{32,64}\b/g, (found) => this.name('hash', found))
        .replace(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{12}\b/g, (found) => this.name('node', found))
        .replace(/\b127\.0\.0\.1:\d+\b/g, '127.0.0.1:<port>').replace(/localhost:\d+/g, 'localhost:<port>');
    }
    // Tasks of another machine arrive in the order of their sealed names, which are random.
    if (Array.isArray(value) && ['tasks', 'scheduledTasks'].includes(key)) value = [...value].sort((a: any, b: any) => (String(a?.id) < String(b?.id) ? -1 : 1));
    if (Array.isArray(value)) return value.map((item) => this.calm(item, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)).map(([name, item]) => [this.calm(name) as string, this.calm(item, name)]));
    return value;
  }
  note(step: string, value: Json) {
    const full = `${this.scene} | ${step}`;
    let name = full;
    for (let n = 2; this.records.some((item) => item.step === name); n += 1) name = `${full} #${n}`;
    this.records.push({ step: name, value: this.calm(value) });
  }
  async send(at: Machine, method: string, target: string, { body, raw, who = 'owner', headers = {}, timeout = 60_000 }: Ask = {}): Promise<Answer> {
    const server = at.server;
    const all: { [key: string]: string } = { 'accept-encoding': 'identity', origin: server.url, 'sec-fetch-site': 'same-origin', ...headers };
    if (who === 'owner') all.cookie = server.cookie;
    else if (who !== 'none') all.authorization = `Bearer ${who}`;
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    if (payload !== undefined && !('content-type' in all)) all['content-type'] = 'application/json';
    const reply = await fetch(server.url + (/^\/(api|auth)/.test(target) ? target : BASE + target), { method, headers: all, body: payload, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    const bytes = Buffer.from(await reply.arrayBuffer());
    const text = bytes.toString('utf8');
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch { if (/gzip|image/.test(reply.headers.get('content-type') ?? '')) parsed = `<${reply.headers.get('content-type')} ${bytes.length > 0}>`; }
    const kept: { [key: string]: string } = {};
    reply.headers.forEach((value, name) => { if (!quiet.has(name)) kept[name] = value; });
    return { status: reply.status, headers: kept, body: parsed, text: bytes.toString('latin1') };
  }
  async ask(step: string, at: Machine, method: string, target: string, options: Ask = {}, fits: (body: any) => boolean = () => true): Promise<Answer> {
    const send = () => this.send(at, method, target, options).catch((error): Answer => ({ status: 0, headers: {}, body: String(error), text: '' }));
    // The answer that fits is the one compared: a second question may already meet the next state.
    const end = Date.now() + 20_000;
    let reply = await send();
    while (!fits(reply.body) && Date.now() < end) { await Bun.sleep(150); reply = await send(); }
    this.note(step, { status: reply.status, headers: reply.headers, body: reply.body });
    const last = this.records.at(-1) as Record;
    last.asked = { method, target: (/^\/(api|auth)/.test(target) ? target : BASE + target).split('?')[0] as string, who: options.who === undefined || options.who === 'owner' ? 'owner' : options.who === 'none' ? 'none' : 'device', status: reply.status };
    return reply;
  }
  async until(step: string, at: Machine, target: string, fits: (body: any, reply: Answer) => boolean, seconds = 30): Promise<Answer> {
    const end = Date.now() + seconds * 1000;
    let reply = await this.send(at, 'GET', target);
    while (!fits(reply.body, reply) && Date.now() < end) { await Bun.sleep(150); reply = await this.send(at, 'GET', target); }
    if (step) this.note(step, { status: reply.status, body: reply.body, ...(Date.now() >= end ? { waited: 'to the end' } : {}) });
    return reply;
  }
  async wait(what: () => boolean, seconds = 20) { const end = Date.now() + seconds * 1000; while (!what() && Date.now() < end) await Bun.sleep(100); return what(); }
  // What the servers asked the service since the last look. The same question asked again says nothing new,
  // and how often a background pass came round depends on the clock.
  passed(step: string, keep: (item: Logged) => boolean = () => true) {
    const list = this.service.log.slice(this.seen);
    this.seen = this.service.log.length;
    const shown = new Map<string, Json>();
    // The phone is played here, and how often it looks for its answer is a matter of speed.
    for (const item of list.filter((entry) => keep(entry) && !entry.headers['user-agent']?.startsWith('Bun/'))) {
      const name = `${item.who} ${item.method} ${String(this.calm(item.path))} ${item.status}`;
      shown.set(name, this.calm({ headers: item.headers, body: item.body }));
    }
    this.note(`${step}: sent to the service`, Object.fromEntries([...shown].sort(([x], [y]) => x.localeCompare(y))));
  }
  read(at: Machine, name: string): any { const file = path.join(at.server.dir, 'data', name); if (!existsSync(file)) return null; const text = readFileSync(file, 'utf8'); try { return JSON.parse(text); } catch { return text; } }
  file(step: string, at: Machine, name: string) {
    const file = path.join(at.server.dir, 'data', name);
    const found = this.read(at, name);
    this.note(`${step}: ${name}`, found === null ? '<missing>' : { mode: (statSync(file).mode & 0o777).toString(8), text: readFileSync(file, 'utf8').endsWith('\n') ? 'ends with a line' : 'no last line', value: found });
  }
  files(step: string, at: Machine, folder: string) {
    const root = path.join(at.server.dir, 'data', folder);
    this.note(`${step}: ${folder}/`, existsSync(root) ? readdirSync(root, { recursive: true }).map(String).filter((name) => statSync(path.join(root, name)).isFile()).sort() : '<missing>');
  }
  // Events of a server since the last look, each different one once.
  // Forgets what was told so far: how much of it came before this moment is chance.
  async drained(at: Machine) { await this.told('', at); this.records.pop(); this.lastTold.delete(at); }
  async told(step: string, at: Machine, type = /^openchamber:account/, brief = false) {
    await Bun.sleep(300);
    // Both servers tell the state of sync at most once a second, so an early look finds kinds
    // they had not come to yet. The event that says what the server answers by now is the last.
    if (String(type).includes('sync-changed')) {
      const states = (status: any) => JSON.stringify(Object.entries(status?.namespaces ?? {}).map(([name, kind]: any) => [name, kind.state]).sort());
      await this.until('', at, '/sync/status', (body) => !body.configured || states(body.status) === states((at.events as any[]).findLast((event) => type.test(event?.type ?? ''))?.properties?.status), 5);
    }
    const list = at.events.slice(at.from).filter((event: any) => type.test(event?.type ?? event?.payload?.type ?? ''));
    at.from = at.events.length;
    const shown: string[] = [];
    // Which kind was on its way when an event left is a matter of milliseconds.
    for (const event of list as any[]) for (const item of [event?.properties?.status, ...Object.values(event?.properties?.status?.namespaces ?? {})] as any[]) if (item && ['syncing', 'idle'].includes(item.state)) { item.state = 'idle or syncing'; if ('lastSyncedAt' in item) item.lastSyncedAt = Date.now(); }
    // The old server names a waiting device a moment after it first shows it. One that
    // came through an invitation waits only until the same look lets it in.
    const named = list.filter((event: any) => !(event?.properties?.accounts ?? []).some((account: any) => account.pendingEnrolments?.some((item: any) => item.deviceName === null) || account.invitation && account.pendingEnrolments?.length));
    // The last state may be told again, and whether that is before or after this look is chance.
    const last = this.lastTold.get(at);
    // A heartbeat and a look at the accounts both notice a removal. How far the next account
    // has come when the event leaves depends on which of them is first, on the old server too.
    if (brief) for (const event of named as any[]) if (event?.properties?.signedOutRemotely?.length && event.properties.status?.machine) event.properties.status.machine = '<the next account>';
    for (const event of named) { const text = JSON.stringify(this.calm(event)); if ((shown.at(-1) ?? last) !== text) shown.push(text); }
    if (shown.length) this.lastTold.set(at, shown.at(-1) as string);
    // How many looks at the way to a new state were told is a matter of speed.
    if (brief) shown.splice(0, shown.length, ...shown.filter((text, i) => !(shown.slice(i + 1).some((later) => later.includes('"openchamber:account.changed"') && later.includes('"signedOutRemotely":[]')) && text.includes('"openchamber:account.changed"') && text.includes('"signedOutRemotely":[]'))));
    // The state of sync leaves at most once a second, so which steps on the way it shows is chance. The last one counts.
    if (String(type).includes('sync-changed')) shown.splice(0, shown.length - 1);
    this.note(`${step}: events`, [...new Set(shown)].sort().map((text) => JSON.parse(text) as Json));
  }
  async signIn(at: Machine, account = 'acc_first', note = false) {
    const started = await this.send(at, 'POST', '/sign-in', { body: {} });
    this.service.answer(started.body.userCode, account);
    const reply = await this.until('', at, '/status', (body) => body.signIn === null && body.accounts?.some((item: any) => item.id === account) && (!note || body.machine?.instanceId && body.machine.relay !== 'none'), 20);
    if (note) this.note('signed in', { status: reply.status, body: reply.body });
    return (this.read(at, 'openchamber-account.json')?.accounts ?? []).find((item: any) => item.accountId === account)?.deviceId as string;
  }
  keys = async (at: Machine, account = 'acc_first') => (await this.send(at, 'GET', '/keys')).body?.accounts?.find((item: any) => item.accountId === account);
  async keysAre(at: Machine, state: string, account = 'acc_first', seconds = 30) { return this.until('', at, '/keys', (body) => body.accounts?.find((item: any) => item.accountId === account)?.keys === state, seconds); }
  async setUp(at: Machine, account = 'acc_first') {
    await this.keysAre(at, 'needs-setup', account);
    const kit = (await this.send(at, 'POST', `/accounts/${account}/keys/setup`)).body.kit as string;
    await this.send(at, 'POST', `/accounts/${account}/keys/draft/confirm`, { body: { check: kit.replaceAll('-', '').slice(-4) } });
    await this.keysAre(at, 'ready', account);
    return kit;
  }
  // The machine `at` joins through a code typed on `by`.
  session(at: Machine, claims: { [name: string]: unknown }): string {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const at0 = Math.floor(Date.now() / 1000);
    const text = `${part({ alg: 'HS256' })}.${part({ type: 'ui-session', ...claims, iat: at0, exp: at0 + 3600 })}`;
    const key = readFileSync(path.join(at.server.dir, 'data/jwt-secret'), 'utf8').trim();
    const name = /oc_ui_session\w*/.exec(at.server.cookie)?.[0] ?? 'oc_ui_session';
    return `${name}=${text}.${createHmac('sha256', key).update(text).digest('base64url')}`;
  }
  async join(at: Machine, by: Machine, account = 'acc_first') {
    await this.keysAre(at, 'needs-enrolment', account);
    const started = (await this.send(at, 'POST', `/accounts/${account}/keys/enrol`, { body: {} })).body;
    const shown = await this.until('', by, '/keys', (body) => body.accounts?.find((item: any) => item.accountId === account)?.pendingEnrolments?.length > 0);
    const id = shown.body.accounts.find((item: any) => item.accountId === account)?.pendingEnrolments[0]?.id;
    await this.send(by, 'POST', `/accounts/${account}/keys/enrolments/${id}/approve`, { body: { code: started.code } });
    await this.keysAre(at, 'ready', account);
  }
  async again(at: Machine, kind: Kind = at.kind, extra: { [name: string]: string } = {}) {
    at.listening.abort();
    at.server.child.kill('SIGTERM');
    await Promise.race([at.server.child.exited, Bun.sleep(8000)]);
    at.server.child.kill('SIGKILL');
    await at.server.child.exited;
    // The server inside its box ends a moment after the box, and another one refuses a folder in use.
    await Bun.sleep(1000);
    await open(at, kind, this.options, at.server.name, true, extra);
  }
}

async function open(at: Machine, kind: Kind, { old, blood, binds }: Options, name: string, keep = false, extra: { [name: string]: string } = {}) {
  at.server = await startServer(name, kind, { old, blood, identity: name === 'a' ? hubIdentity : peerIdentity, keep, binds, answers: { '*': at.code.answer },
    extra: { OPENCHAMBER_ACCOUNT_API_URL: API, OPENCHAMBER_ACCOUNT_RELAY_URL: 'https://relay.test', NODE_EXTRA_CA_CERTS: '/etc/ssl/certs/parity-ca.pem', ...Object.fromEntries((process.env.ACCOUNT_ENV ?? '').split(' ').filter(Boolean).map((item) => item.split('=') as [string, string])), ...extra } });
  at.kind = kind;
  const listening = new AbortController();
  at.listening = listening;
  const reply = await fetch(`${at.server.url}/api/openchamber/events`, { signal: listening.signal, headers: { accept: 'text/event-stream', origin: at.server.url, cookie: at.server.cookie } });
  void (async () => {
    const decoder = new TextDecoder();
    let rest = '';
    try {
      for await (const chunk of reply.body as unknown as AsyncIterable<Uint8Array>) {
        const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n\n');
        rest = parts.pop() ?? '';
        for (const part of parts) {
          const data = part.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
          if (data) try { at.events.push(JSON.parse(data) as Json); } catch { at.events.push(data); }
        }
      }
    } catch { /* closed */ }
    if (!listening.signal.aborted) console.error(`the events of ${at.server.name} ended by themselves`);
  })();
}

if (import.meta.main) {
  const [chain = '', pair = '', old = '', blood = '', out = '', only = '.'] = process.argv.slice(2);
  const scenes = chains[chain];
  if (!scenes || !/^(old|blood)-(old|blood)$/.test(pair) || !out) throw new Error('Usage: play.ts <chain> <kind-kind> <old checkout> <blood binary> <out.json> [regexp]');
  const service = startService();
  const outside = await startOutside();
  // One computer reaches another one through a relay there. The other chains leave it dead.
  const relay = chain === 'brought' ? await startRelay() : null;
  if (relay) process.env.ACCOUNT_ENV = `${process.env.ACCOUNT_ENV ?? ''} OPENCHAMBER_RELAY_URL=${relay.url}`;
  let play: Play | null = null;
  try {
    const [first, second] = pair.split('-') as [Kind, Kind];
    const made = ([first, second] as Kind[]).map((kind) => ({ kind, code: openCode(), events: [], from: 0 }) as unknown as Machine);
    await Promise.all(made.map((at, i) => open(at, at.kind, { old, blood, binds: outside.binds }, i === 0 ? 'a' : 'b')));
    play = new Play(made[0] as Machine, made[1] as Machine, service, await openCore(old), outside, { old, blood, binds: outside.binds });
    for (const [name, scene] of Object.entries(scenes)) {
      if (!new RegExp(only).test(name)) continue;
      const began = performance.now();
      play.begin(name);
      try { await scene(play); } catch (error) { play.records.push({ step: `${name} | scene broke`, value: String(error instanceof Error ? error.stack : error).split('\n').slice(0, 3).join(' ').slice(0, 400) }); }
      console.log(`${pair} ${chain}: ${name}, ${Math.round((performance.now() - began) / 100) / 10} s`);
    }
  } finally {
    if (play) writeFileSync(out, JSON.stringify(play.records, null, 1));
    if (process.env.ACCOUNT_LOGS && play) for (const at of [play.a, play.b]) for (const name of ['log.txt', 'err.txt']) writeFileSync(`${out}.${at.server.name}.${name}`, readFileSync(path.join(at.server.dir, name)));
    await stopAll();
    outside.stop();
    relay?.stop();
    service.stop();
  }
  process.exit(0);
}
