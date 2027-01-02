// One scene on one pair of computers: what was asked, what came back, what the other computer got
// and what stayed on disk, with random and local values replaced by stable names.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { PASSWORD } from '../fixtures.ts';
import type { Json } from '../model.ts';
import { callsOf, startGit, type Door, type Passed, type Relay, type Server } from './world.ts';

export type Record = { step: string; value: Json };
type Ask = { body?: Json; raw?: string; who?: 'owner' | 'none' | string; headers?: { [key: string]: string }; timeout?: number };
export type Answer = { status: number; headers: { [key: string]: string }; body: any; text: string };
const quiet = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'x-powered-by', 'etag']);
// How a request travels is not behaviour: lengths and connection reuse belong to the HTTP client.
const wire = new Set(['accept', 'host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'sec-websocket-key', 'sec-websocket-extensions']);

export class Play {
  records: Record[] = [];
  private names = new Map<string, string>();
  private seen = 0;
  private own: [string, string][] = [];
  private closers: (() => void)[] = [];
  constructor(readonly hub: Server, readonly peer: Server, readonly door: Door, readonly relay: Relay) { this.seen = door.log.length; }

  // The same random value gets the same name everywhere in the scene, so a mixed up id still shows.
  private name(kind: string, value: string) {
    let found = this.names.get(value);
    if (!found) { found = `<${kind} ${[...this.names.values()].filter((item) => item.startsWith(`<${kind} `)).length + 1}>`; this.names.set(value, found); }
    return found;
  }
  calm(value: Json, key = ''): Json {
    if (typeof value === 'number') return Math.abs(value - Date.now()) < 86_400_000 || Math.abs(value * 1000 - Date.now()) < 86_400_000 ? '<now>'
      : ['ownerPid', 'cpuLoad', 'memoryAvailable', 'memoryTotal', 'diskFree', 'diskTotal', 'uptime', 'rttMs', 'connectedClients'].includes(key) ? '<measured>' : value;
    if (typeof value === 'string') {
      // How loaded the test computer is says nothing about a server.
      if (key === 'kind' && value === 'busy') return 'idle';
      if (key === 'state' && value === 'connecting') return 'connected';
      if (key === 'reason' && value === 'pressure') return 'only';
      // A recorded answer is compared on other computers too.
      if (value === hostname()) return '<computer>';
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
        // How much of its window a model used is known only once its list was read, which takes a moment after a restart.
        .replace(/Context: 15(\/100k \(0%\))? /g, 'Context: 15 ')
        // Either end of the same cut stream may be noticed first, also by the old server on its own.
        .replace(/(?<=The server inside the space could not be reached: )(The machine closed the connection|\/p\/tools\/docker exec exited with code 1)$/, '<cut>')
        .replace(/\b[0-3] min(?=[, )])/g, '<minutes>')
        // The stand-in counts through all scenes of a run.
        .replace(/\bmsg_stub\d+/g, (found) => this.name('message', found)).replace(/\bses_stub\d+/g, (found) => this.name('chat', found))
        .replace(/\bmsg_(?!7d1e0)[0-9a-zA-Z]{20,}/g, (found) => this.name('message', found))
        .replace(/\bses_(?!7d1e1f2d66ffe)[0-9a-zA-Z]{20,}/g, (found) => this.name('chat', found))
        .replace(/%2F(spaces|nodes)%2F([0-9a-f]{12})/g, (_, kind, id) => `%2F${kind}%2F${this.name('node', id)}`)
        .replace(/\b[0-9a-f]{40}\b/g, '<commit>')
        // How long an agent took, and when its server started.
        .replace(/(agent\(\) #\d+[^:]*: )\d+ ms/g, '$1<ms>')
        .replace(/^(linux:.*):\d+$/, '$1:<ticks>')
        // Where express failed is a list of its own files.
        .replace(/(<pre>[^<]*)<br>[\s\S]*?<\/pre>/g, '$1</pre>')
        .replace(/(?<=password\\*":\\*"|< )[\w-]{43}(?![\w-])/g, (found) => this.name('token', found))
        .replace(/\b[0-9a-f]{24}\b/g, (found) => this.name('client', found))
        .replace(/\b[0-9a-f]{12}\b/g, (found) => this.name('node', found))
        .replace(/\b[0-9A-F]{4}-[0-9A-F]{4}\b/g, '<fingerprint>')
        .replace(/oc_ui_session_\d+=[^;]*/g, 'oc_ui_session=<session>')
        .replace(/\b[0-9a-f]{32}(?=\.previews\.)/g, (found) => this.name('label', found))
        .replace(/socket hang up|read ECONNRESET/, 'The machine closed the connection')
        // A cut stream is noticed first as its end or as the end of its command.
        .replace(/(?<=inside could not be reached: )(The machine closed the connection|\S+ exec exited with code 1)/, '<cut>')
        .replace(/\b[0-9a-f]{64}\b/g, '<hash>')
        .replace(new RegExp(`\\b(${this.hub.port}|${this.peer.port}|${this.door.port}|${this.relay.port})\\b`, 'g'), '<port>');
    }
    if (key === 'imagePulling' && typeof value === 'boolean') return '<measured>';
    if (Array.isArray(value)) return value.map((item) => this.calm(item, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
      // When a machine's picture is first known is a matter of time.
      .filter(([name]) => !(key === 'last' && name === 'icon')).map(([name, item]) => [this.calm(name) as string,
      ['secret', 'signature', 'sig', 'nonce', 'challenge', 'sealed'].includes(name) && typeof item === 'string' ? `<${name}>` : this.calm(item, name)]));
    return value;
  }
  // A value of this pair alone, such as the address of a server the scene started.
  same(value: string, name: string) { this.names.set(value, name); this.own.push([value, name]); }
  note(step: string, value: Json) {
    let name = step;
    for (let n = 2; this.records.some((item) => item.step === name); n += 1) name = `${step} #${n}`;
    this.records.push({ step: name, value: this.calm(value) });
  }
  async send(server: Server, method: string, target: string, { body, raw, who = 'owner', headers = {}, timeout = 40_000 }: Ask = {}): Promise<Answer> {
    const all: { [key: string]: string } = { 'accept-encoding': 'identity', origin: server.url, 'sec-fetch-site': 'same-origin', ...headers };
    if (who === 'owner') all.cookie = headers.cookie ?? server.cookie;
    else if (who !== 'none') all.authorization = `Bearer ${who}`;
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    if (payload !== undefined && !all['content-type']) all['content-type'] = 'application/json';
    const reply = await fetch(server.url + target, { method, headers: all, body: payload, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
    // Which addresses a run reached, for reports/machines.md.
    if (process.env.PARITY_COVER) appendFileSync(process.env.PARITY_COVER, `${method}\t${target.split('?')[0]}\t${reply.status}\n`);
    const text = await reply.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch { /* text */ }
    const kept: { [key: string]: string } = {};
    reply.headers.forEach((value, name) => { if (!quiet.has(name)) kept[name] = value; });
    return { status: reply.status, headers: kept, body: parsed, text };
  }
  // Asks and writes the whole answer down.
  async ask(step: string, server: Server, method: string, target: string, options: Ask = {}): Promise<Answer> {
    const reply = await this.send(server, method, target, options).catch((error): Answer => ({ status: 0, headers: {}, body: String(error), text: '' }));
    this.note(step, { status: reply.status, headers: reply.headers, body: reply.body });
    return reply;
  }
  // Asks until the answer fits. The last answer is written down either way.
  async until(step: string, server: Server, target: string, fits: (body: any, reply: Answer) => boolean, seconds = 30): Promise<Answer> {
    const end = Date.now() + seconds * 1000;
    let reply = await this.send(server, 'GET', target);
    while (!fits(reply.body, reply) && Date.now() < end) { await Bun.sleep(200); reply = await this.send(server, 'GET', target); }
    this.note(step, { status: reply.status, body: reply.body });
    return reply;
  }
  // What the hub asked the other computer since the last look. Repeated status questions are one.
  passed(step: string, keep: (item: Passed) => boolean = () => true) {
    const list = this.door.log.slice(this.seen);
    this.seen = this.door.log.length;
    const shown = new Map<string, Json>();
    for (const item of list.filter(keep)) {
      // Asked once more or less, depending on who was first.
      if (item.path === '/api/sessions/status?origin=own') continue;
      let body: Json = item.body;
      try { body = JSON.parse(item.body) as Json; } catch { /* text */ }
      const headers = Object.fromEntries(Object.entries(item.headers).filter(([name]) => !wire.has(name)));
      const name = `${item.method} ${String(this.calm(item.path))}`;
      // An answer that was cut with its connection says nothing about the request.
      if (item.status === 0 && shown.has(name)) continue;
      shown.set(name, this.calm({ headers, body, status: item.status }));
    }
    this.records.push({ step: `${step}: sent to the machine`, value: Object.fromEntries([...shown].sort(([a], [b]) => a.localeCompare(b))) });
  }
  file(step: string, server: Server, name: string, key = '') {
    const file = path.join(server.dir, 'data', name);
    let value: Json = '<missing>';
    if (existsSync(file)) { const text = readFileSync(file, 'utf8'); try { value = JSON.parse(text) as Json; } catch { value = text; } }
    this.note(`${step}: ${name}`, key ? (value as { [name: string]: Json })?.[key] ?? '<missing>' : value);
  }
  calls(step: string, server: Server, program: string) { this.note(`${step}: ${program}`, callsOf(server, program).map((item) => item.args)); }
  // Events of one server while the scene runs.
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
        for await (const chunk of reply.body as unknown as AsyncIterable<Uint8Array>) {
          const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n\n');
          rest = parts.pop() ?? '';
          for (const part of parts) {
            const data = part.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n');
            if (data) try { events.push(JSON.parse(data) as Json); } catch { events.push(data); }
          }
        }
      } catch { /* closed */ }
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
