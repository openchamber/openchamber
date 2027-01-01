import { existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Call, Catalog, Group, Json } from './model.ts';
import type { Server } from './stand.ts';

// Headers that say nothing about behaviour. Everything else is compared.
export const quietHeaders: Record<string, string> = {
  date: 'clock', connection: 'transport', 'keep-alive': 'transport', 'transfer-encoding': 'transport', 'content-length': 'the body itself is compared', 'x-powered-by': 'names Express',
};
// Files that belong to one server only or to background work.
export const quietFiles: [RegExp, string][] = [
  [/\.sqlite(-shm|-wal)?$|^message-search/, 'databases of other groups'], [/^logs\/|^run\/|^bin\/|^plugins\/|^runtime-bridge\.json$/, 'files of the running process'],
  [/\.lock(\.\d+)?$|\.last-good$|\.sock$|\.tmp-|\.tmp$/, 'locks, sockets, backups and unfinished writes'],
];
export type Reply = { status: number; headers: Record<string, string>; body: Json; text: boolean };
export type Seen = { reply: Reply; files: Record<string, Json>; modes: Record<string, number>; sent: string[] };
// `name` is the symptom: what differs, without the values. `old` and `now` are for people.
export type Diff = { name: string; old: string; now: string; key: string };

const near = (value: number) => Math.abs(value - Date.now()) < 86_400_000;
export const calm = (value: Json, own: Server): Json => {
  if (typeof value === 'number') return near(value) ? '<now ms>' : near(value * 1000) ? '<now s>' : value;
  if (typeof value === 'string') {
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) && near(Date.parse(value))) return '<now iso>';
    return value.replaceAll(own.url, '<server>').replace(new RegExp(`(?<![0-9a-f])${new URL(own.url).port}(?![0-9a-f])`, 'g'), '<port>').replaceAll(/run\/instances\/\d+-[0-9a-f-]{36}/g, 'run/instances/<id>').replaceAll(/linux:[0-9a-f-]{36}:\d+/g, 'linux:<process>').replaceAll(/damaged-\d{4}-[\dTZ-]+/g, 'damaged-<now>');
  }
  if (Array.isArray(value)) return value.map((item) => calm(item, own));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'pid' && typeof item === 'number' ? '<pid>'
    : key === 'token' && typeof item === 'string' && /^[\w-]{43}$/.test(item) ? '<secret>' : calm(item, own)]));
  return value;
};
export const parse = (text: string): { value: Json; text: boolean } => {
  try { return { value: JSON.parse(text), text: false }; } catch { return { value: text, text: true }; }
};
export const kind = (value: Json | undefined) => (value === undefined ? 'nothing' : value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value);
export const brief = (value: Json | undefined) => { const text = value === undefined ? 'nothing' : JSON.stringify(value); return text.length > 160 && !process.env.PARITY_FULL ? `${text.slice(0, 160)}…` : text; };

export const form = (reply: Reply) => (!reply.text ? 'JSON' : /^<!doctype/i.test(String(reply.body)) ? 'a page' : 'plain text');

export function differences(where: string, old: Json | undefined, now: Json | undefined, out: Diff[] = [], at = '', key = ''): Diff[] {
  if (old === now) return out;
  if (Array.isArray(old) && Array.isArray(now) && old.length === now.length) {
    old.forEach((item, i) => differences(where, item, now[i], out, `${at}[]`, key));
    return out;
  }
  if (old && now && typeof old === 'object' && typeof now === 'object' && !Array.isArray(old) && !Array.isArray(now)) {
    for (const name of new Set([...Object.keys(old), ...Object.keys(now)])) {
      differences(where, Object.hasOwn(old, name) ? old[name] : undefined, Object.hasOwn(now, name) ? now[name] : undefined, out, `${at}.${name.slice(0, 60)}`, key || name);
    }
    return out;
  }
  out.push({ name: `${where}${at} ${kind(old)} -> ${kind(now)}`, old: brief(old), now: brief(now), key });
  return out;
}

export const walk = (root: string, at = '', out = new Map<string, string>()) => {
  let entries;
  try { entries = readdirSync(path.join(root, at), { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const name = at ? `${at}/${entry.name}` : entry.name;
    if (quietFiles.some(([pattern]) => pattern.test(name))) continue;
    if (entry.isDirectory()) walk(root, name, out);
    else try { const s = statSync(path.join(root, name)); out.set(name, `${s.mtimeMs}:${s.size}:${s.ino}:${s.mode & 0o777}`); } catch { /* gone meanwhile */ }
  }
  return out;
};

export class Pair {
  private marks = new Map<string, Map<string, string>>();
  requests = 0;
  private first = new Map<string, Set<string>>();
  private made = new Set<string>();
  constructor(readonly group: Group, readonly catalog: Catalog, readonly servers: Server[]) {}

  // The state files are written, not removed: the old server keeps the last valid text of a file that vanished.
  // Both servers watch these files, and work left from the last sequence can still write them. Wait until they stay.
  async reset() {
    await Promise.all(this.servers.map(async (server) => {
      const data = path.join(server.dir, 'data');
      const right = () => Object.entries(this.catalog.baseline).every(([name, text]) => existsSync(path.join(data, name)) && readFileSync(path.join(data, name), 'utf8') === text);
      for (let quiet = 0, turn = 0; quiet < 2; turn += 1) {
        if (turn > 40) throw new Error(`${server.name} keeps rewriting its state`);
        if (right()) quiet += 1;
        else { quiet = 0; for (const [name, text] of Object.entries(this.catalog.baseline)) this.put(server, name, text); }
        await Bun.sleep(20);
      }
      for (const name of readdirSync(data)) if (name.includes('.damaged-')) rmSync(path.join(data, name), { force: true });
      // Files that only the requests of this search create would hide the next time they are created.
      const first = this.first.get(server.name) ?? new Set(walk(data).keys());
      this.first.set(server.name, first);
      for (const name of this.made) if (!first.has(name)) rmSync(path.join(data, name), { force: true });
      this.marks.set(server.name, walk(data));
      await fetch(server.stub);
    }));
  }
  private async adopt() {
    const [first, ...others] = this.servers as [Server, ...Server[]];
    await Promise.all(others.map(async (server) => {
      const text = (own: Server, name: string) => { const file = path.join(own.dir, 'data', name); return existsSync(file) ? readFileSync(file, 'utf8') : ''; };
      for (let quiet = 0, turn = 0; quiet < 2 && turn < 40; turn += 1) {
        const wrong = this.group.state.filter((name) => text(first, name) !== text(server, name));
        if (wrong.length === 0) quiet += 1; else quiet = 0;
        for (const name of wrong) this.put(server, name, text(first, name));
        await Bun.sleep(15);
      }
      this.marks.set(server.name, walk(path.join(server.dir, 'data')));
    }));
  }
  put(server: Server, name: string, text: string) {
    const file = path.join(server.dir, 'data', name);
    writeFileSync(`${file}.parity.tmp`, text, { mode: 0o600 });
    renameSync(`${file}.parity.tmp`, file);
  }
  async ask(server: Server, call: Call): Promise<Seen> {
    const headers: Record<string, string> = { ...call.headers, 'accept-encoding': 'identity' };
    if (call.auth !== 'none') headers.cookie = call.auth === 'wrong cookie' ? server.cookie.replace(/=.{8}/g, '=wrongwro') : server.cookie;
    if (call.auth === 'foreign origin') Object.assign(headers, { origin: 'https://elsewhere.invalid', 'sec-fetch-site': 'cross-site' });
    else if (call.auth !== 'no origin') Object.assign(headers, { origin: server.url, 'sec-fetch-site': 'same-origin' });
    this.requests += 1;
    const init: RequestInit = { method: call.method, headers, redirect: 'manual' };
    if (call.body !== null) init.body = new TextEncoder().encode(call.body);
    const answer = await fetch(server.url + call.target, init);
    const { value, text } = parse(await answer.text());
    const reply: Reply = { status: answer.status, headers: {}, body: calm(value, server), text };
    for (const [name, item] of answer.headers) if (!(name in quietHeaders)) reply.headers[name] = name === 'etag' ? '<etag>' : String(calm(item, server));
    const { files, modes } = this.changed(server);
    const log = await (await fetch(server.stub)).json() as { method: string; path: string; body: string }[];
    const sent = log.map((item) => `${item.method} ${item.path}${item.body && ` ${item.body}`}`).filter((item) => !this.catalog.background.includes(item.split('?')[0] ?? ''));
    return { reply, files, modes, sent };
  }
  // Files of the profile that changed since the last look.
  private changed(server: Server): { files: Record<string, Json>; modes: Record<string, number> } {
    const files: Record<string, Json> = {};
    const modes: Record<string, number> = {};
    const data = path.join(server.dir, 'data');
    const before = this.marks.get(server.name) ?? new Map();
    const after = walk(data);
    for (const [name, mark] of after) if (before.get(name) !== mark && !name.endsWith('.parity.tmp')) try {
      const shown = name.replace(/damaged-.*/, 'damaged-<now>');
      files[shown] = calm(parse(readFileSync(path.join(data, name), 'utf8')).value, server);
      modes[shown] = Number(mark.slice(mark.lastIndexOf(':') + 1));
    } catch { /* gone meanwhile */ }
    for (const name of before.keys()) if (!after.has(name)) files[name] = '<removed>';
    this.marks.set(server.name, after);
    return { files, modes };
  }
  judge(call: Call, old: Seen, now: Seen, upstream: string[]): Diff[] {
    const out: Diff[] = [];
    // What was unusual about the request names the symptom better than its address:
    // a refusal of a foreign page is one difference, not one per route.
    const place = call.odd ? call.shape : `${call.route}${call.shape && ` (${call.shape})`}`;
    const kindOf = (status: number) => (status < 400 ? 'answered' : String(status));
    const [asked, asks] = [old.sent, now.sent].map((list) => list.filter((item) => !item.startsWith('GET ') || upstream.some((prefix) => item.startsWith(`GET ${prefix}`))).sort()) as [string[], string[]];
    const sentElse = asked.join('\n') !== asks.join('\n');
    const same = old.reply.status === now.reply.status;
    // A caller who is turned away is one difference, whatever else is odd about the request.
    if (!same && call.auth !== 'owner' && [401, 403].includes(now.reply.status)) out.push({ name: `${call.auth}: the new server answers ${now.reply.status}`, old: `${old.reply.status} ${brief(old.reply.body)}`, now: `${now.reply.status} ${brief(now.reply.body)}`, key: '' });
    else if (!same) out.push({ name: call.odd ? `${place}: the new server answers ${now.reply.status}` : `${place}: ${kindOf(old.reply.status)} -> ${kindOf(old.reply.status) === kindOf(now.reply.status) ? now.reply.status : kindOf(now.reply.status)}`, old: `${old.reply.status} ${brief(old.reply.body)}`, now: `${now.reply.status} ${brief(now.reply.body)}`, key: '' });
    else if (sentElse) { /* The text of a refusal follows from who was asked. */ }
    else if (old.reply.status >= 400 || old.reply.text || now.reply.text) {
      const [a, b] = [brief(old.reply.body), brief(now.reply.body)];
      const bothPages = old.reply.text && now.reply.text && form(old.reply) === 'a page' && form(now.reply) === 'a page';
      if (a !== b && !bothPages) out.push({ name: `a refusal in other words: ${form(old.reply)} -> ${form(now.reply)}${form(old.reply) === form(now.reply) ? `, ${call.route} ${old.reply.status}` : ''}`, old: a, now: b, key: '' });
    } else differences(`${call.route} answer`, old.reply.body, now.reply.body, out);
    if (same) for (const name of new Set([...Object.keys(old.reply.headers), ...Object.keys(now.reply.headers)])) {
      const [a, b] = [old.reply.headers[name], now.reply.headers[name]];
      // The type of a refusal follows from its text, compared above.
      if (name === 'content-type' && old.reply.status >= 400) continue;
      if (a !== b) out.push({ name: `header ${name}: ${(a ?? 'nothing').slice(0, 60)} -> ${(b ?? 'nothing').slice(0, 60)}`, old: a ?? 'nothing', now: b ?? 'nothing', key: '' });
    }
    // Files follow the answer: when one side refused, they differ by the same cause.
    if (!same) return out;
    // A file rewritten with the same content is not a difference, so compare every touched file on both sides.
    for (const name of new Set([...Object.keys(old.files), ...Object.keys(now.files)])) {
      const [a, b] = [this.touched('old', name, old), this.touched('now', name, now)];
      if (this.group.state.includes(name) || a !== undefined && b !== undefined) differences(`file ${name}`, this.view(name, a), this.view(name, b), out);
      else out.push({ name: `file ${name}: ${a === undefined ? 'not written' : 'written'} -> ${b === undefined ? 'not written' : 'written'}`, old: brief(a), now: brief(b), key: '' });
      if (this.group.state.includes(name)) {
        const [ma, mb] = [this.touchedMode('old', name, old), this.touchedMode('now', name, now)];
        if (ma !== undefined && mb !== undefined && ma !== mb) out.push({ name: `mode ${name}: ${ma.toString(8)} -> ${mb.toString(8)}`, old: ma.toString(8), now: mb.toString(8), key: '' });
      }
    }
    // A refused request asks nothing further, that is the same difference again.
    if (same && sentElse) out.push({ name: `${place}: asks OpenCode something else`, old: asked.join(', ') || 'nothing', now: asks.join(', ') || 'nothing', key: '' });
    // A setting has one name wherever it shows, so one fault in it is one symptom.
    const settings = new Set(this.catalog.keys);
    for (const diff of out) if (settings.has(diff.key.replace(/ (saved at|per client|more)$/, ''))) {
      diff.name = diff.name.replace(/^\w+ \S+ answer/, 'answer').replace(/^file \S+?\.json/, 'file');
      // Whatever is wrong deeper in one setting is one question to its owner.
      const [place, ...kinds] = [diff.name.slice(0, diff.name.indexOf('.')), diff.name];
      if (kinds[0]?.startsWith(`${place}.${diff.key}.`) || kinds[0]?.startsWith(`${place}.${diff.key}[]`)) diff.name = `${place}.${diff.key} differs inside`;
    }
    return [...new Map(out.map((diff) => [diff.name, diff])).values()];
  }
  private view(name: string, content: Json | undefined) { return content === undefined || !this.group.view ? content : this.group.view(name, content); }
  private touched(side: 'old' | 'now', name: string, seen: Seen): Json | undefined {
    if (Object.hasOwn(seen.files, name)) return seen.files[name];
    const server = side === 'old' ? this.servers[0] : this.servers.at(-1);
    if (!server) return undefined;
    const file = path.join(server.dir, 'data', name);
    return existsSync(file) ? calm(parse(readFileSync(file, 'utf8')).value, server) : undefined;
  }
  private touchedMode(side: 'old' | 'now', name: string, seen: Seen): number | undefined {
    if (Object.hasOwn(seen.modes, name)) return seen.modes[name];
    const server = side === 'old' ? this.servers[0] : this.servers.at(-1);
    if (!server) return undefined;
    try { return statSync(path.join(server.dir, 'data', name)).mode & 0o777; } catch { return undefined; }
  }
  // One request to every server. What the two old servers disagree about is noise.
  async step(call: Call, known: ReadonlySet<string> = new Set()): Promise<{ diffs: Diff[]; noise: string[]; status: number; seen: Seen[] }> {
    const seen = await Promise.all(this.servers.map((server) => this.ask(server, call)));
    const upstream = this.group.routes.find((route) => `${route.method} ${route.path}` === call.route)?.upstream ?? [];
    const [a, b] = seen as [Seen, Seen];
    const last = seen.at(-1) as Seen;
    let all = this.judge(call, a, last, upstream);
    if (all.some((diff) => diff.name.startsWith('file ') && !known.has(diff.name))) {
      // One of them can still be writing. Look at the files again before calling it a difference.
      await Bun.sleep(80);
      for (const [i, server] of this.servers.entries()) {
        const again = this.changed(server);
        Object.assign((seen[i] as Seen).files, again.files);
        Object.assign((seen[i] as Seen).modes, again.modes);
      }
      all = this.judge(call, a, last, upstream);
    }
    const noise = this.servers.length > 2 ? new Set(this.judge(call, a, b, upstream).map((diff) => diff.name)) : new Set<string>();
    for (const item of seen) for (const name of Object.keys(item.files)) if (!this.group.state.includes(name)) this.made.add(name);
    // After a known difference the servers hold different state. Give them the old
    // server's, or every later answer would repeat the same difference.
    if (call.method !== 'GET' && all.some((diff) => known.has(diff.name) && (diff.name.startsWith('file') || a.reply.status !== last.reply.status))) await this.adopt();
    return { diffs: all.filter((diff) => !noise.has(diff.name)), noise: [...noise], status: a.reply.status, seen };
  }
}
