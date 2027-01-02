import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { PASSWORD } from '../fixtures.ts';
import { clockShift } from '../clock.ts';
import type { Json } from '../model.ts';
import { isFields, parsed } from './fields.ts';
import { callsOf, startGit, type Door, type Passed, type Relay, type Server } from './world.ts';

export type Record = { step: string; value: Json };
type Ask = { body?: Json; raw?: string; who?: 'owner' | 'none' | string; headers?: { [key: string]: string }; timeout?: number };
export type Answer = { status: number; headers: { [key: string]: string }; body: any; text: string };
const quiet = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'x-powered-by', 'etag']);
const wire = new Set(['accept', 'host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'sec-websocket-key', 'sec-websocket-extensions']);

export class Play {
  records: Record[] = [];
  private names = new Map<string, string>();
  private seen = 0;
  private before = new Set<string>();
  private own: [string, string][] = [];
  private closers: (() => void)[] = [];
  constructor(readonly hub: Server, readonly peer: Server, readonly door: Door, readonly relay: Relay) {
    this.seen = door.log.length;
    for (const item of door.log) if (item.headers.authorization) this.before.add(item.headers.authorization);
  }

  private name(kind: string, value: string) {
    let found = this.names.get(value);
    if (!found) { found = `<${kind} ${[...this.names.values()].filter((item) => item.startsWith(`<${kind} `)).length + 1}>`; this.names.set(value, found); }
    return found;
  }
  calm(value: Json, key = ''): Json {
    // The clock of a run stands on a fixed day, while the kernel dates files by the real one.
    if (typeof value === 'number') return [Date.now(), Date.now() - clockShift()].some((now) => Math.abs(value - now) < 86_400_000 || Math.abs(value * 1000 - now) < 86_400_000) ? '<now>'
      : ['ownerPid', 'cpuLoad', 'memoryAvailable', 'memoryTotal', 'diskFree', 'diskTotal', 'uptime', 'rttMs', 'connectedClients'].includes(key) ? '<measured>' : value;
    if (typeof value === 'string') {
      if (key === 'kind' && value === 'busy') return 'idle';
      if (key === 'state' && value === 'connecting') return 'connected';
      if (key === 'reason' && value === 'pressure') return 'only';
      if (value === hostname()) return '<computer>';
      value = value.replace(`moved to ${hostname()}`, 'moved to <computer>');
      if ((key === 'x' || key === 'y') && /^[\w-]{43}$/.test(value)) return '<key>';
      if (key === 'user-agent') return value.replace(/^Bun\/[\d.]+$/, 'Bun');
      let text = value;
      for (const [own, name] of [[this.door.url, '<machine>'], [this.hub.url, '<hub>'], [this.peer.url, '<peer>'], [this.relay.url, '<relay>'], [`127.0.0.1:${this.door.port}`, '<machine host>'],
        [`127.0.0.1:${this.relay.port}`, '<relay host>'], [this.hub.serverId, '<hub id>'], [this.peer.serverId, '<machine id>'], [PASSWORD, '<password>'], [startGit(), '<git>'], [startGit().slice(7), '<git host>']] as const) text = text.replaceAll(own, name);
      for (const [own, name] of this.own) text = text.replaceAll(own, name).replaceAll(own.replace('http://', ''), `${name.slice(0, -1)} host>`);
      text = text.replace(/\bpath_([A-Za-z0-9_-]{20,})/g, (_, code) => `path_(${Buffer.from(code, 'base64url')})`);
      return text.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, (date) => Math.abs(Date.parse(date) - Date.now()) < 7 * 86_400_000 ? '<now>' : date)
        .replace(/oc_(client|url)_[\w-]{20,}/g, (found) => this.name('token', found))
        .replace(/pair_[0-9a-f]{24}/g, (found) => this.name('pairing', found))
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (found) => this.name('uuid', found))
        .replace(/git_network_[\w-]+|git_[0-9a-f-]{20,}/g, (found) => this.name('operation', found))
        .replace(/(?<=\/worktree\/[^/]*\/)(feature-one)-[a-z]+-[a-z]+\d*/g, '$1-<two words>')
        .replace(/Context: 15(\/100k \(0%\))? /g, 'Context: 15 ')
        .replace(/\b[0-3] min(?=[, )])/g, '<minutes>')
        .replace(/\bmsg_stub\d+/g, (found) => this.name('message', found)).replace(/\bses_stub\d+/g, (found) => this.name('chat', found))
        .replace(/\bmsg_(?!7d1e0)[0-9a-zA-Z]{20,}/g, (found) => this.name('message', found))
        .replace(/\bses_(?!7d1e1f2d66ffe)[0-9a-zA-Z]{20,}/g, (found) => this.name('chat', found))
        .replace(/%2F(spaces|nodes)%2F([0-9a-f]{12})/g, (_, kind, id) => `%2F${kind}%2F${this.name('node', id)}`)
        .replace(/\b[0-9a-f]{40}\b/g, '<commit>')
        .replace(/(agent\(\) #\d+[^:]*: )\d+ ms/g, '$1<ms>')
        .replace(/^(linux:.*):\d+$/, '$1:<ticks>')
        .replace(/(<pre>[^<]*)<br>[\s\S]*?<\/pre>/g, '$1</pre>')
        .replace(/(?<=password\\*":\\*"|< )[\w-]{43}(?![\w-])/g, (found) => this.name('token', found))
        .replace(/\b[0-9a-f]{24}\b/g, (found) => this.name('client', found))
        .replace(/\b[0-9a-f]{12}\b/g, (found) => this.name('node', found))
        .replace(/\b[0-9A-F]{4}-[0-9A-F]{4}\b/g, '<fingerprint>')
        .replace(/oc_ui_session_\d+=[^;]*/g, 'oc_ui_session=<session>')
        .replace(/\b[0-9a-f]{32}(?=\.previews\.)/g, (found) => this.name('label', found))
        .replace(/socket hang up|read ECONNRESET/, 'The machine closed the connection')
        .replace(/(?<=The server inside the space could not be reached: )(The machine closed the connection|\/p\/tools\/docker exec exited with code 1)$/, '<cut>')
        .replace(/\b[0-9a-f]{64}\b/g, '<hash>')
        .replace(new RegExp(`\\b(${this.hub.port}|${this.peer.port}|${this.door.port}|${this.relay.port})\\b`, 'g'), '<port>');
    }
    if (key === 'imagePulling' && typeof value === 'boolean') return '<measured>';
    if (Array.isArray(value)) return value.map((item) => this.calm(item, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
      .filter(([name]) => !(key === 'last' && name === 'icon')).map(([name, item]) => [String(this.calm(name)),
      ['secret', 'signature', 'sig', 'nonce', 'challenge', 'sealed'].includes(name) && typeof item === 'string' ? `<${name}>` : this.calm(item, name)]));
    return value;
  }
  same(value: string, name: string) { this.names.set(value, name); this.own.push([value, name]); }
  note(step: string, value: Json) {
    let name = step;
    for (let n = 2; this.records.some((item) => item.step === name); n += 1) name = `${step} #${n}`;
    this.records.push({ step: name, value: this.calm(value) });
  }
  async send(server: Server, method: string, target: string, { body, raw, who = 'owner', headers = {}, timeout = 40_000 }: Ask = {}): Promise<Answer> {
    const all: { [key: string]: string } = {};
    Object.assign(all, { 'accept-encoding': 'identity', origin: server.url, 'sec-fetch-site': 'same-origin', ...headers });
    if (who === 'owner') all.cookie = headers.cookie ?? server.cookie;
    else if (who !== 'none') all.authorization = `Bearer ${who}`;
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    if (payload !== undefined && !all['content-type']) all['content-type'] = 'application/json';
    const reply = await fetch(server.url + target, { method, headers: all, body: payload, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    if (process.env.PARITY_COVER) appendFileSync(process.env.PARITY_COVER, `${method}\t${target.split('?')[0]}\t${reply.status}\n`);
    const text = await reply.text();
    let answerBody: any = text;
    try { answerBody = parsed(text); } catch {}
    const kept: { [key: string]: string } = {};
    reply.headers.forEach((value, name) => { if (!quiet.has(name)) kept[name] = value; });
    return { status: reply.status, headers: kept, body: answerBody, text };
  }
  async ask(step: string, server: Server, method: string, target: string, options: Ask = {}): Promise<Answer> {
    const reply = await this.send(server, method, target, options).catch((error): Answer => ({ status: 0, headers: {}, body: String(error), text: '' }));
    this.note(step, { status: reply.status, headers: reply.headers, body: reply.body });
    return reply;
  }
  async until(step: string, server: Server, target: string, fits: (body: any, reply: Answer) => boolean, seconds = 30): Promise<Answer> {
    const end = Date.now() + seconds * 1000;
    let reply = await this.send(server, 'GET', target);
    while (!fits(reply.body, reply) && Date.now() < end) { await Bun.sleep(200); reply = await this.send(server, 'GET', target); }
    this.note(step, { status: reply.status, body: reply.body });
    return reply;
  }
  passed(step: string, keep: (item: Passed) => boolean = () => true) {
    const list = this.door.log.slice(this.seen);
    this.seen = this.door.log.length;
    const before = this.before;
    this.before = new Set();
    const shown = new Map<string, Json>();
    for (const item of list.filter(keep)) {
      if (item.path === '/api/sessions/status?origin=own') continue;
      // A request that was under way when the scene before removed its machine. Only the first list of a scene leaves it out,
      // and only when the machine refused its key.
      if (before.has(item.headers.authorization ?? '') && (item.status === 401 || item.status === 0)) continue;
      let body: Json = item.body;
      try { body = parsed(item.body); } catch {}
      const headers = Object.fromEntries(Object.entries(item.headers).filter(([name]) => !wire.has(name)));
      const name = `${item.method} ${String(this.calm(item.path))}`;
      if (item.status === 0 && shown.has(name)) continue;
      shown.set(name, this.calm({ headers, body, status: item.status }));
    }
    this.records.push({ step: `${step}: sent to the machine`, value: Object.fromEntries([...shown].sort(([a], [b]) => a.localeCompare(b))) });
  }
  file(step: string, server: Server, name: string, key = '', without: (value: Json) => void = () => {}) {
    const file = path.join(server.dir, 'data', name);
    let value: Json = '<missing>';
    if (existsSync(file)) { const text = readFileSync(file, 'utf8'); try { value = parsed(text); without(value); } catch { value = text; } }
    this.note(`${step}: ${name}`, key ? ((isFields(value) ? value[key] : undefined) ?? '<missing>') : value);
  }
  calls(step: string, server: Server, program: string) { this.note(`${step}: ${program}`, callsOf(server, program).map((item) => item.args)); }
  async listen(server: Server, target: string, who = 'owner') {
    const abort = new AbortController();
    this.closers.push(() => abort.abort());
    const events: Json[] = [];
    const reply = await fetch(server.url + target, { signal: abort.signal, headers: { accept: 'text/event-stream', origin: server.url, ...(who === 'owner' ? { cookie: server.cookie } : { authorization: `Bearer ${who}` }) } });
    let ended = false;
    void (async () => {
      const decoder = new TextDecoder();
      let rest = '';
      try {
        if (reply.body) {
          const reader = reply.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const parts = (rest + decoder.decode(value, { stream: true })).split('\n\n');
            rest = parts.pop() ?? '';
            for (const part of parts) {
              const data = part.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
              if (data) try { events.push(parsed(data)); } catch { events.push(data); }
            }
          }
        }
      } catch {}
      ended = true;
    })();
    return { status: reply.status, events, ended: () => ended, close: () => abort.abort(),
      wait: async (fits: (event: any) => boolean, seconds = 20) => { const end = Date.now() + seconds * 1000; while (Date.now() < end) { const found = events.find(fits); if (found) return found; await Bun.sleep(100); } return null; } };
  }
  // The socket every window keeps open. Some news goes only there, some only to the event stream.
  async socket(server: Server, target = '/api/global/event/ws') {
    const events: Json[] = [];
    const ws = new WebSocket(server.url.replace('http', 'ws') + target, { headers: { origin: server.url, cookie: server.cookie } } as never);
    this.closers.push(() => ws.close());
    ws.onmessage = (event) => { const frame = JSON.parse(String(event.data)) as { payload?: Json }; if (frame.payload) events.push(frame.payload); };
    await new Promise<void>((done) => { ws.onopen = () => done(); ws.onerror = () => { events.push('refused'); done(); }; });
    return { events };
  }
  async end() { for (const close of this.closers) close(); }
}
export const password = PASSWORD;
