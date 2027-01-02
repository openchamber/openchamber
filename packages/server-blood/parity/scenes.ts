// Plays scenes to every server of a stand and names what Blood does differently.
//   bun scenes.ts <scenes file> <old|blood> <out.json> <state.json ...>
//   bun scenes.ts <scenes file,...> <record|replay> <cases.jsonl> <state.json ...>   the daily check
// A scene is a small world: what OpenCode and the providers answer, which files the profile and the
// home hold, and the requests. Random requests hardly ever meet a login, a provider and its answer at
// once, so these groups list them. The requests go to the two old servers too: what they disagree
// about is noise. Needs a stand started with --world.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { calm, parse, quietFiles, quietHeaders } from './compare.ts';
import type { Json } from './model.ts';
import type { Server } from './stand.ts';
import type { Scene as Core } from './stub.ts';
import { stamps, unseal } from './unseal.ts';

export type Answer = { status?: number; json?: Json; text?: string; base64?: string; headers?: Record<string, string>; wait?: number; drop?: boolean; part?: boolean; slow?: number; cases?: (Answer & { has: string })[] };
export type Talk = { say?: Json; text?: string; bytes?: string; pause?: number; until?: string; seconds?: number; line?: number; close?: number; drop?: boolean };
export type Step = {
  // Keeps values of the answer, name to path: a later step says {{name}}. Random ones are compared as <name>,
  // those after `=` as they are.
  take?: Record<string, string>; method?: string; target: string; auth?: 'owner' | 'none' | 'device' | 'hub'; headers?: Record<string, string>; body?: Json; raw?: string;
  // Events OpenCode sends before the request, and how long to let the server work afterwards.
  events?: Json[]; settle?: number; blind?: boolean;
  // Asks this address after the step until its answer no longer holds the text: work goes on and its length is no difference.
  while?: [target: string, text: string];
  // Sends the browser's session beside another sign-in.
  both?: boolean; core?: Core; world?: Record<string, Answer | Answer[]>;
  // Talks over a web socket instead: what to send and what to wait for.
  talk?: Talk[];
  // Several requests at once. They are one step, compared in the order given.
  together?: Step[] };
export type Scene = { name: string; core?: Core; world?: Record<string, Answer | Answer[]>; files?: Record<string, Json>; steps: Step[];
  // Files outside the data folder whose content is compared at the end, like `project/.git/config`.
  look?: string[];
  // What a neighbour of this group does meanwhile: requests to OpenCode and files by this pattern.
  skip?: string;
  // The same for the bodies of requests: what the server still does for an earlier scene.
  hush?: string;
  // Listens to /api/notifications/stream meanwhile, or to another stream, for the events that match `only`.
  listen?: boolean | { stream: string; only: string };
  // A read that fails halfway: how many of the requests sent beside the failed one still go out is a race.
  loose?: boolean;
  // Keeps what was asked before a step that gives the service other answers. Without it only what came after counts.
  whole?: boolean;
  // The sessions of this scene. What a server still does about the sessions of the last one is not compared.
  mine?: string };
// How often a server asked the sign-in broker meanwhile is chance, and so are the secrets in it.
const polled = <T extends { url: string; body: string }>(list: T[]): T[] => {
  const fixed = list.map((item) => /\/v1\/oauth\/linear\/|linear\.app\/oauth\/token/.test(item.url) ? { ...item, body: item.body.replace(/"(state|claimSecret)":"[^"]*"/g, '"$1":"<random>"').replace(/code_verifier=[\w-]+/, 'code_verifier=<random>') } : item);
  return fixed.filter((item, i) => !item.url.endsWith('/linear/poll') || fixed.findIndex((one) => one.url === item.url && one.body === item.body) === i);
};
type Seen = { answers: Json; asked: Json; core: Json; files: Json; heard?: Json };
export type Difference = { scene: string; place: string; old: string; now: string };

// What went out before the failure was known is a race on both sides. A write never is.
const settle = (scene: Scene, old: Seen, now: Seen): Seen => {
  if (!scene.loose || !Array.isArray(old.asked) || !Array.isArray(now.asked)) return now;
  const odd = (a: Json[], b: Json[]) => { const left = b.map(ordered); return a.filter((item) => { const at = left.indexOf(ordered(item)); if (at >= 0) left.splice(at, 1); return at < 0; }); };
  // A GraphQL question is a POST that changes nothing.
  const asks = ({ request, body }: { request: string; body?: Json }) => request.startsWith('GET ') || /^POST \S+\/graphql$/.test(request) && !/\bmutation\b/.test(JSON.stringify(body ?? 'mutation'));
  const reads = (list: Json[]) => list.every((item) => asks(item as { request: string; body?: Json }));
  return reads(odd(now.asked, old.asked)) && reads(odd(old.asked, now.asked)) ? { ...now, asked: old.asked } : now;
};

const wide = Number(process.env.WIDE ?? 220);
const brief = (value: Json | undefined) => { const text = value === undefined ? 'nothing' : JSON.stringify(value); return text.length > wide ? `${text.slice(0, wide)}…` : text; };
// Seconds left move between two requests. Everything else has to match.
// Times of a recording move with the clock. Both sides name them by what may stay the same:
// seconds from now, the moment itself, and seconds from this midnight.
const timed = /<([ts]) (-?\d+) (-?\d+) (-?\d+)>/g;
// Older recordings marked a date twice, once as a date and once as the number inside the mark.
const once = (text: string) => text.replace(/<t -?\d+ (<t -?\d+ -?\d+ -?\d+>) -?\d+>/g, '$1');
function sameTimes(was: string, is: string) {
  const [old, now] = [once(was), once(is)];
  if (old.replace(timed, '<$1>') !== now.replace(timed, '<$1>')) return false;
  const [x, y] = [old, now].map((text) => [...text.matchAll(timed)].map((item) => item.slice(2).map(Number)));
  return (x ?? []).every((left, i) => left.some((value, k) => Math.abs(value - (y?.[i]?.[k] ?? Infinity)) <= (k === 0 || old.includes('<s ') && k === 1 ? 8 : 0)));
}
export function moving(value: Json, began: number): Json {
  const day = 86_400_000, midnight = Math.floor(began / day) * day;
  const mark = (at: number, text: string) => (Math.abs(at - began) < 400 * day ? `<t ${Math.round((at - began) / 1000)} ${Math.round(at)} ${Math.round((at - midnight) / 1000)}>` : text);
  const text = (item: string) => item.replace(/"durationMs":\d+/g, '"durationMs":<ms>').replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)/g, (found) => mark(Date.parse(found), found)).replace(/(?<!<t -?\d+ )\b1[78]\d{8}(\d{3})?\b/g, (found) => mark(Number(found) * (found.length === 10 ? 1000 : 1), found))
    .replace(/\b\d{4}-\d\d-\d\d\b/g, (found) => { const days = (Date.parse(found) - midnight) / day; return Math.abs(days) <= 12 ? `<day ${days}>` : found; });
  const walk = (item: Json): Json => {
    if (typeof item === 'string') return text(item);
    if (typeof item === 'number') { const at = item > 1e12 ? item : item * 1000; return at > 1.6e12 && at < 2e12 ? mark(at, String(item)) === String(item) ? item : mark(at, '') : item; }
    if (Array.isArray(item)) return item.map(walk);
    return item && typeof item === 'object' ? Object.fromEntries(Object.entries(item).map(([key, inner]) => [text(key), typeof inner === 'number' && /(After|window)Seconds$/.test(key) ? `<s ${Math.round(inner)} ${Math.round(began / 1000 + inner)} 0>` : walk(inner)])) : item;
  };
  const out = walk(value) as { [key: string]: Json };
  // The player sorted these by text, and the times were part of it.
  for (const key of ['asked', 'core']) if (Array.isArray(out[key])) out[key] = [...out[key]].sort((x, y) => { const [a, b] = [x, y].map((item) => ordered(item).replace(timed, '<t>')); return (a ?? '') < (b ?? '') ? -1 : 1; });
  return out;
}
const loose = /\.(resetAfterSeconds|retryAfter|windowSeconds)$/;
export function compare(at: string, old: Json | undefined, now: Json | undefined, out: [string, string, string][] = []) {
  if (old === now) return out;
  if (typeof old === 'number' && typeof now === 'number' && (loose.test(at) ? Math.abs(old - now) <= 3 : Math.abs(old - now) <= Math.abs(old) * 1e-12)) return out;
  if (typeof old === 'string' && typeof now === 'string' && /<[ts] /.test(old) && sameTimes(old, now)) return out;
  if (Array.isArray(old) && Array.isArray(now) && old.length === now.length) { old.forEach((item, i) => compare(`${at}[${i}]`, item, now[i], out)); return out; }
  if (old && now && typeof old === 'object' && typeof now === 'object' && !Array.isArray(old) && !Array.isArray(now)) {
    const [a, b] = [Object.keys(old), Object.keys(now)];
    for (const key of new Set([...a, ...b])) compare(`${at}.${key}`, Object.hasOwn(old, key) ? old[key] : undefined, Object.hasOwn(now, key) ? now[key] : undefined, out);
    // The interface draws some of these maps in their own order.
    if (/windows$|models$/.test(at) && a.length === b.length && a.some((key, i) => key !== b[i]) && a.every((key) => b.includes(key))) out.push([`${at} order`, a.join(' '), b.join(' ')]);
    return out;
  }
  out.push([at, brief(old), brief(now)]);
  return out;
}

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[1-7][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;
// A time inside an address or a file name.
const moment = /(?<=[=-])1[78]\d{11}\b/g;
// The pages of Express name its source lines, so only their title counts.
const pages = (text: string) => (/^<!doctype/i.test(text) ? '<a page>' : text);
const walk = (root: string, at = '', out: Record<string, string> = {}) => {
  let entries;
  try { entries = readdirSync(path.join(root, at), { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const name = at ? `${at}/${entry.name}` : entry.name;
    if (quietFiles.some(([pattern]) => pattern.test(name))) continue;
    if (entry.isDirectory()) walk(root, name, out);
    else try { const s = statSync(path.join(root, name)); out[name] = `${s.mtimeMs}:${s.size}:${s.ino}:${(s.mode & 0o777).toString(8)}`; } catch { /* gone */ }
  }
  return out;
};
// Sound is named by its bytes.
const words = async (answer: Response) => {
  if (!/^audio\//.test(answer.headers.get('content-type') ?? '')) return answer.text();
  const sound = Buffer.from(await answer.arrayBuffer());
  return `${sound.length} bytes ${createHash('sha256').update(sound).digest('hex')}`;
};
// Plays the lines of a conversation. Several connections may take part, each with a number.
async function converse(server: Server, step: Step, headers: Record<string, string>): Promise<Json> {
  const heard: Json[] = [];
  const lines = new Map<number, { socket: WebSocket; got: Json[]; ended: boolean; open: Promise<void> }>();
  const line = (number: number) => {
    const known = lines.get(number);
    if (known) return known;
    const socket = new WebSocket(server.url.replace('http', 'ws') + step.target, { headers } as unknown as string[]);
    const got: Json[] = [];
    const own = { socket, got, ended: false, open: new Promise<void>((done) => { socket.onopen = () => done(); socket.addEventListener('close', () => done()); }) };
    socket.onmessage = (event) => { got.push(calm(parse(String(event.data)).value, server)); };
    socket.onclose = (event) => { own.ended = true; got.push(`closed ${event.code} ${event.reason}`); };
    socket.onerror = () => {};
    lines.set(number, own);
    heard.push(got);
    return own;
  };
  for (const item of step.talk ?? []) {
    const own = line(item.line ?? 0);
    await own.open;
    if (item.say !== undefined) own.socket.send(JSON.stringify(item.say));
    if (item.text !== undefined) own.socket.send(item.text);
    if (item.bytes !== undefined) own.socket.send(Buffer.from(item.bytes, 'base64'));
    if (item.until) {
      const wanted = new RegExp(item.until);
      const end = Date.now() + (item.seconds ?? 10) * 1000;
      while (Date.now() < end && !own.ended && !own.got.some((seen) => wanted.test(JSON.stringify(seen)))) await Bun.sleep(5);
    }
    if (item.pause) await Bun.sleep(item.pause);
    if (item.close) own.socket.close(item.close);
    if (item.drop) own.socket.terminate();
  }
  await Bun.sleep(60);
  for (const own of lines.values()) { own.socket.onclose = null; own.socket.onmessage = null; own.socket.close(); }
  return heard;
}
// A form with a file, without the random line between its parts and with the sound named by its bytes.
const formed = (item: { headers: Record<string, string>; body: string }) => {
  const mark = /boundary=([^;]+)/.exec(item.headers['content-type'] ?? '')?.[1];
  if (!mark) return item;
  const body = item.body.startsWith('base64:') ? Buffer.from(item.body.slice(7), 'base64') : Buffer.from(item.body);
  const parts = body.toString('latin1').split(`--${mark}`).slice(1, -1).map((part) => {
    const at = part.indexOf('\r\n\r\n');
    const content = Buffer.from(part.slice(at + 4, -2), 'latin1');
    const file = /filename=/.test(part.slice(0, at));
    return `${part.slice(2, at)} = ${file ? `${content.length} bytes ${createHash('sha256').update(content).digest('hex')}` : content.toString('utf8')}`;
  });
  return { ...item, headers: { ...item.headers, 'content-type': item.headers['content-type']?.replace(mark, '<line>') ?? '' }, body: parts.join('\n') };
};
// The library of the old server names itself and the computer in every request.
const bare = (item: { url: string; headers: Record<string, string> }) => (/\/(speech|transcriptions|speak|listen)$|^https:\/\/(speech\.example\.com|host\.docker\.internal|huggingface\.co|raw\.githubusercontent\.com(?!\/openchamber\/openchamber\/)|files\.pythonhosted\.org)|\/releases\/download\/(?!canary\/)/.test(item.url)
  ? { ...item, headers: Object.fromEntries(Object.entries(item.headers).filter(([name]) => !/^(x-stainless-|user-agent$)/.test(name))) } : item) as never;
const sound = (bytes: Buffer) => (bytes.length > 200_000 || bytes.includes(0) ? `${bytes.length} bytes ${createHash('sha256').update(bytes).digest('hex')}` : bytes.toString('utf8'));
// Approvals are signed with a secret the server made up, unless the scene gave it one.
const approvals = (text: string) => (/"identitySecret": "(?!invented)[\w-]{43}"/.test(text) ? text.replace(/("(?:identitySecret|digest)": ")[\w-]{43}"/g, '$1<made up>"') : text);
const quietCore = (line: string) => /^GET \/api\/(info|event|plugin|location|session|session\/active|health|experimental\/automation|project)(\?|$)/.test(line);

// A paired phone and a paired computer, issued once on each server.
const clients = new Map<string, Promise<string>>();
const ids = new Map<string, string>();
const ordered = (value: unknown) => JSON.stringify(value, (key, item: unknown) => (['state', 'claimSecret'].includes(key) && typeof item === 'string' && item.length === 43 ? '<random>' : item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([x], [y]) => (x < y ? -1 : 1))) : item));
// A push names its phones in any order.
const phones = (item: Json) => { const body = (item as { body?: { tokens?: string[] } }).body; if (Array.isArray(body?.tokens)) body.tokens.sort(); return item; };
const marks: [string, string][] = [];
// A plugin notice without a tag of its own gets a random one.
const pluginTags = ['deploy', 'one', 'stay', 'x', 'x'.repeat(128)].map((tag) => createHash('sha256').update(tag).digest('hex').slice(0, 16));
const client = (server: Server, kind: 'device' | 'hub') => {
  const key = `${server.url} ${kind}`;
  const known = clients.get(key) ?? fetch(`${server.url}/api/client-auth/clients`, { method: 'POST', headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: JSON.stringify({ label: kind, clientKind: kind === 'hub' ? 'hub' : 'mobile', ...(kind === 'hub' ? { hubServerId: 'srv_0123456789abcdef' } : {}) }) }).then(async (answer) => {
    const body = await answer.json() as { token?: string; client?: { id: string } };
    if (!body.token) throw new Error(`${server.name} did not issue a ${kind}: ${answer.status} ${JSON.stringify(body)}`);
    const id = body.client?.id ?? '';
    ids.set(key, id);
    marks.push([createHash('sha256').update(`client:${id}`).digest('hex'), `<${kind}>`], [id, `<${kind}>`]);
    return body.token;
  });
  clients.set(key, known);
  return known;
};

export async function play(server: Server, scene: Scene): Promise<Seen> {
  const data = path.join(server.dir, 'data');
  for (const [name, content] of Object.entries(scene.files ?? {})) {
    const file = path.join(server.dir, name);
    if (content === null) { rmSync(file, { force: true, recursive: true }); continue; }
    if (typeof content === 'string' && content.startsWith('-> ')) { rmSync(file, { force: true, recursive: true }); mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); symlinkSync(content.slice(3), file); continue; }
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const bytes = content && typeof content === 'object' && !Array.isArray(content) && typeof content.base64 === 'string' && Object.keys(content).length === 1 ? Buffer.from(content.base64, 'base64') : null;
    writeFileSync(file, bytes ?? (typeof content === 'string' ? content : JSON.stringify(content)), { mode: 0o600 });
  }
  const set = async (core: Core | undefined, world: Scene['world']) => Promise.all([
    core && fetch(server.stub, { method: 'PUT', body: JSON.stringify(core).replaceAll('<port>', new URL(server.url).port) }), world && fetch(server.world ?? '', { method: 'PUT', body: JSON.stringify(world) })]);
  await set(scene.core ?? {}, scene.world ?? {});
  const heard: Json[] = [];
  const end = new AbortController();
  if (scene.listen) {
    const other = typeof scene.listen === 'object' ? scene.listen : null;
    const stream = await fetch(`${server.url}${other?.stream ?? '/api/notifications/stream'}`, { headers: { cookie: server.cookie, origin: server.url, accept: 'text/event-stream' }, signal: end.signal });
    void (async () => {
      let text = '';
      const decoder = new TextDecoder();
      for await (const chunk of stream.body as unknown as AsyncIterable<Uint8Array>) {
        text += decoder.decode(chunk, { stream: true });
        const parts = text.split('\n\n');
        text = parts.pop() ?? '';
        for (const part of parts) if (other ? new RegExp(other.only).test(part) : !/settings-changed|session-statuses-ready/.test(part)) heard.push(calm(parse(part.replace(/^data: /, '')).value, server));
      }
    })().catch(() => {});
    await Bun.sleep(150);
  }
  const before = walk(data);
  await Promise.all([fetch(server.stub), fetch(server.world ?? '')]);
  // The mark of an account is a secret of each server. A later step gives it back as `<account>`.
  let account = '';
  // The name of a voice key is a secret of each server too. `<key 0>` is the first one a scene saw.
  const names: string[] = [];
  const named = (text: string) => text.replace(/("(?:keyId|openaiCompatibleKeyId)":")([\w-]{43})"/g, (_, head: string, id: string) => { if (!names.includes(id)) names.push(id); return `${head}<key ${names.indexOf(id)}>"`; });
  type Asked = { method: string; url: string; headers: Record<string, string>; body: string };
  const outside = async () => await (await fetch(server.world ?? '')).json() as Asked[];
  const earlier: Asked[] = [];
  const taken = new Map<string, string>();
  const filled = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_, name) => taken.get(name as string) ?? (name === 'agentToken' ? readFileSync(path.join(server.dir, 'agent-token'), 'utf8') : undefined) ?? `<no ${name as string}>`);
  const ask = async (step: Step): Promise<Json> => {
    if (step.world && scene.whole) earlier.push(...await outside());
    if (step.core || step.world) await set(step.core, step.world);
    if (step.events) await fetch(`${server.stub}/events`, { method: 'POST', body: JSON.stringify(step.events) });
    if (!step.target) { await Bun.sleep(step.settle ?? 0); return null; }
    const headers: Record<string, string> = { origin: server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity', ...Object.fromEntries(Object.entries(step.headers ?? {}).map(([name, value]) => [name, filled(value)])) };
    if (step.auth === 'device' || step.auth === 'hub') headers.authorization = `Bearer ${await client(server, step.auth)}`;
    if (step.both || !step.auth || step.auth === 'owner') headers.cookie = server.cookie;
    if (step.talk) return converse(server, step, headers);
    const init: RequestInit = { method: step.method ?? 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(40_000) };
    if (step.body !== undefined) { init.body = filled(JSON.stringify(step.body)).replaceAll('<port>', new URL(server.url).port).replace(/"=(\d+)"/g, '$1').replace('<account>', account).replace(/<key (\d)>/g, (_, at: string) => names[Number(at)] ?? '<unknown>'); headers['content-type'] ??= 'application/json'; }
    if (step.raw !== undefined) init.body = step.raw;
    let reply: Json;
    try {
      const answer = await fetch(server.url + filled(step.target).replace('<device>', ids.get(`${server.url} device`) ?? ''), init);
      const shown: Record<string, Json> = {};
      for (const [name, value] of answer.headers) if (!(name in quietHeaders)) shown[name] = name === 'etag' ? '<etag>' : calm(value, server);
      const said = named(await words(answer));
      for (const [name, at] of Object.entries(step.take ?? {})) {
        let value: Json | undefined = parse(said).value;
        for (const part of at.replace(/^=/, '').split('.')) value = value && typeof value === 'object' ? (value as Record<string, Json>)[part] : undefined;
        if (value === undefined || value === null) continue;
        taken.set(name, String(value));
        if (!at.startsWith('=') && !marks.some(([mark]) => mark === String(value))) marks.push([String(value), `<${name}>`]);
      }
      reply = { status: answer.status, headers: shown, body: calm(parse(pages(said).replace(/("account":")([0-9a-f]{32,64})"/, (_, head, mark) => { account = mark as string; return `${head}<account>"`; })).value, server) };
    } catch (error) { reply = `no answer: ${error instanceof Error ? error.name : 'unknown'}`; }
    if (step.blind) reply = (reply as { status: number }).status;
    if (step.settle) await Bun.sleep(step.settle);
    for (const end = Date.now() + 20_000; step.while && Date.now() < end;) {
      const answer = await fetch(server.url + step.while[0], { headers: { cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin' } });
      if (!(await answer.text()).includes(step.while[1])) break;
      await Bun.sleep(20);
    }
    return reply;
  };
  const answers: Json[] = [];
  for (const step of scene.steps) answers.push(step.together ? await Promise.all(step.together.map(ask)) : await ask(step));
  end.abort();
  const asked = polled([...earlier, ...await outside()]);
  // Blood's client asks once more when the line is cut in the middle of a GET.
  const cut = JSON.stringify([scene.world, scene.steps]).includes('"drop":true');
  const core = await (await fetch(server.stub)).json() as { method: string; path: string; body: string }[];
  const skip = scene.skip ? new RegExp(scene.skip) : null;
  const hush = scene.hush ? new RegExp(scene.hush) : null;
  // Clearing the notices of a seen chat may still go on when the next scene has begun.
  const ours = (text: string) => !text.includes('ses_') || (scene.mine ? text.includes(scene.mine) : !/ses_\w+n\d+[a-z]?\b/.test(text));
  const files: Record<string, Json> = {};
  const after = walk(data);
  // Empty locks by which Blood servers on one profile take turns, see DOCUMENTATION.md. One with text in it counts.
  for (const [name, mark] of Object.entries(after)) if (before[name] !== mark && !skip?.test(name) && !(name.startsWith('turns/') && mark.split(':')[1] === '0')) {
    // A lock may be gone by the time it is read.
    try { files[name] = { mode: mark.split(':')[3] ?? '', content: calm(parse(name === 'voice-keys.json' ? approvals(readFileSync(path.join(data, name), 'utf8')) : sound(readFileSync(path.join(data, name)))).value, server) }; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  // The guard of a lock lives for milliseconds and may be seen just before the scene.
  for (const name of Object.keys(before)) if (!(name in after) && !name.endsWith('.lock.guard') && !skip?.test(name)) files[name] = 'removed';
  for (const name of scene.look ?? []) files[name] = existsSync(path.join(server.dir, name)) ? calm(parse(readFileSync(path.join(server.dir, name), 'utf8')).value, server) : 'missing';
  // The session of the browser is a secret of each server. Push registrations go by its hash.
  const token = server.cookie.slice(server.cookie.indexOf('=') + 1).split(';')[0] ?? '';
  const key = createHash('sha256').update(token).digest('hex');
  const hide = (text: string) => marks.reduce((all, [mark, name]) => all.replaceAll(mark, name), text)
    .replace(/(\\"at\\":)\d{13}/g, '$1\\"<now ms>\\"')
    .replace(/"git\/\d[\w.]*"/g, '"git/<version>"')
    .replace(/\bidentity-\d{13}-[a-z0-9]+/g, 'identity-<id>')
    // Both hold the random id of the repository.
    .replace(/worktree_[\w-]{43}(?![\w-])/g, 'worktree_<id>')
    .replace(/("inputDigest":")[0-9a-f]{64}/g, '$1<digest>')
    .replace(/plugin-([0-9a-f]{16})/g, (whole, tag) => (pluginTags.includes(tag as string) ? whole : 'plugin-<random>'));
  const plain = (value: Json) => JSON.parse(hide(JSON.stringify(value)).replaceAll(token, '<session>').replaceAll(key, '<session hash>').replaceAll(uuid, '<uuid>').replace(moment, (text) => (Math.abs(Number(text) - Date.now()) < 300_000 ? '<now>' : text))) as Json;
  return { answers: plain(answers), asked: plain(asked.filter((item) => ours(item.body) && !hush?.test(item.body) && !skip?.test(`${item.method} ${item.url}`)).map(formed).map(bare).map(unseal).map(phones)
      .filter((item, i, all) => !cut || item.request.startsWith('POST') || all.findIndex((one) => one.request === item.request) === i)
      // Requests that run at once arrive in any order.
      .sort((x, y) => (ordered(x) < ordered(y) ? -1 : 1))),
    // Blood reads the logins again after an answer, to be sure it still belongs to them.
    core: plain(core.filter((item, i) => item.path !== '/api/credential' || item.method !== 'GET' || core.findIndex((one) => one.path === item.path && one.method === 'GET') === i).map((item) => `${item.method} ${item.path}${item.body && ` ${item.path.endsWith('/synthetic') ? item.body.replace(/"id":"msg_\w+"/, '"id":"<message>"') : item.body}`}`).filter((line) => !quietCore(line) && !skip?.test(line) && ours(line)).sort()), files: plain(stamps(files)), ...(scene.listen ? { heard: plain(heard.filter((item) => ours(JSON.stringify(item)))) } : {}) };
}

// Several differences of a scene with one shape are one place: indexes say nothing.
const place = (at: string) => at.replaceAll(/\[\d+\]/g, '[]').replace(/\.(windows|models)\.[^.]+/g, '.$1.*');

// The daily check keeps what the old server did and plays only Blood.
async function daily(files: string[], mode: string, cases: string, state: string) {
  const { servers } = await Bun.file(state).json() as { servers: Server[] };
  const list: { key: string; scene: Scene }[] = [];
  for (const file of files) for (const [i, scene] of ((await import(path.resolve(`scenes/${file}.ts`))).default as Scene[]).entries()) list.push({ key: `${file}/${i} ${scene.name}`, scene });
  // PARITY_PART=1/3 is the second of three shares.
  const [part = 0, parts = 1] = (process.env.PARITY_PART ?? '').includes('/') ? (process.env.PARITY_PART as string).split('/').map(Number) : [];
  const only = process.env.SCENE ? new RegExp(process.env.SCENE) : null;
  // A scene is known by its name: new ones may stand before it.
  const bare = (key: string) => key.replace(/\/\d+ /, ' ');
  const took = Date.now();
  let requests = 0;
  if (mode === 'record') {
    // With SCENE only these are recorded, the rest stays as it was.
    const before = new Map(only && existsSync(cases) ? readFileSync(cases, 'utf8').split('\n').filter(Boolean).map((line) => [bare(JSON.parse(line).key as string), line]) : []);
    const lines: string[] = [];
    for (const { key, scene } of list) {
      const same = before.get(bare(key));
      if (only && !only.test(key)) { if (same) lines.push(JSON.stringify({ ...JSON.parse(same), key })); continue; }
      const began = Date.now();
      const [a, b] = await Promise.all(servers.slice(0, 2).map(async (server) => moving(await play(server, scene) as unknown as Json, began)));
      const shaky = compare('', a, b).map(([at]) => at);
      lines.push(JSON.stringify({ key, old: a, ...(shaky.length > 0 ? { shaky } : {}) }));
      requests += scene.steps.length;
    }
    writeFileSync(cases, `${lines.join('\n')}\n`);
    console.log(`${lines.length} scenes, ${requests} requests, ${Math.round(readFileSync(cases).length / 1024)} KiB, ${Math.round((Date.now() - took) / 1000)} s`);
    return 0;
  }
  const kept = new Map(readFileSync(cases, 'utf8').split('\n').filter(Boolean).map((line) => { const item = JSON.parse(line) as { key: string; old: Json; shaky?: string[] }; return [item.key, item]; }));
  const accepted = new Set((existsSync(cases.replace('.jsonl', '.accepted.tsv')) ? readFileSync(cases.replace('.jsonl', '.accepted.tsv'), 'utf8') : '').split('\n').filter((line) => line && !line.startsWith('#')));
  const blood = servers.at(-1) as Server;
  let known = 0, wrong = 0, played = 0;
  for (const [i, { key, scene }] of list.entries()) {
    // Neighbours stay together: a scene may see what the one before it left, and so did the recording.
    if (Math.floor(i * parts / list.length) !== part || only && !only.test(key)) continue;
    const want = kept.get(key);
    if (!want) { wrong += 1; console.log(`DIFFERENT\t${key}\tnot recorded, record again`); continue; }
    const began = Date.now();
    const now = moving(await play(blood, scene) as unknown as Json, began);
    played += 1;
    requests += scene.steps.length;
    for (const [at, x, y] of compare('', want.old, settle(scene, want.old as Seen, now as Seen) as Json)) {
      if (want.shaky?.includes(at)) continue;
      const line = `${key}\t${at}: ${x} -> ${y}`;
      if (accepted.has(line)) { known += 1; continue; }
      wrong += 1;
      console.log(`DIFFERENT\t${line}`);
    }
  }
  console.log(`parity ${path.basename(cases, '.jsonl')}: ${requests} requests in ${played} scenes, ${known} accepted, ${wrong} different, ${Math.round((Date.now() - took) / 1000)} s`);
  return played === 0 ? 2 : wrong > 0 ? 1 : 0;
}

if (import.meta.main) {
  if (process.argv[3] === 'record' || process.argv[3] === 'replay') {
    const [files = '', mode = '', cases = '', state = ''] = process.argv.slice(2);
    process.exit(await daily(files.split(','), mode, cases, state));
  }
  const [file = '', target = '', out = '', ...states] = process.argv.slice(2);
  if (states.length === 0) throw new Error('Usage: scenes.ts <scenes file> <old|blood> <out.json> <state.json ...>');
  const only = process.env.SCENE ? new RegExp(process.env.SCENE) : null;
  const every = Number(process.env.EVERY ?? 1);
  const all = ((await import(path.resolve(file))).default as Scene[]).filter((scene, i) => (!only || only.test(scene.name)) && (i % every === 0 || / good$/.test(scene.name)));
  const began = Date.now();
  const found: Difference[] = [];
  const noise: Record<string, number> = {};
  const record: { scene: Scene; old: Seen; now?: Seen | undefined }[] = [];
  let next = 0;
  let requests = 0;
  await Promise.all(states.map(async (state) => {
    const { servers } = await Bun.file(state).json() as { servers: Server[] };
    const [a, b, blood] = servers as [Server, Server, Server | undefined];
    while (next < all.length) {
      const scene = all[next++] as Scene;
      const chosen = target === 'old' ? [a, b] : [a, b, blood as Server];
      const seen = await Promise.all(chosen.map((server) => play(server, scene)));
      requests += scene.steps.length * chosen.length;
      const first = seen[0] as Seen;
      record.push({ scene, old: first, now: seen[2] });
      const shaky = compare('', first, seen[1]).map(([at]) => at);
      for (const at of shaky) noise[place(at)] = (noise[place(at)] ?? 0) + 1;
      const diffs = target === 'old' ? compare('', first, seen[1]) : compare('', first, settle(scene, first as Seen, seen[2] as Seen) as Json).filter(([at]) => !shaky.includes(at));
      for (const [at, old, now] of diffs) found.push({ scene: scene.name, place: at, old, now });
    }
  }));
  const groups = new Map<string, Difference[]>();
  for (const item of found) { const key = place(item.place); groups.set(key, [...groups.get(key) ?? [], item]); }
  const order = new Map(all.map((scene, i) => [scene.name, i]));
  record.sort((x, y) => (order.get(x.scene.name) ?? 0) - (order.get(y.scene.name) ?? 0));
  writeFileSync(out, JSON.stringify({ scenes: all.length, requests, found, noise }, null, 1));
  writeFileSync(out.replace(/\.json$/, '') + '.record.json', JSON.stringify(record));
  const differ = new Set(found.map((item) => item.scene));
  for (const [key, list] of [...groups].sort((x, y) => y[1].length - x[1].length).slice(0, Number(process.env.SHOW ?? 60))) {
    const one = list[0] as Difference;
    console.log(`${String(list.length).padStart(5)}  ${key}\n         ${one.scene}\n         old ${one.old}\n         now ${one.now}`);
  }
  if (Object.keys(noise).length > 0) console.log('noise', JSON.stringify(noise).slice(0, 1500));
  console.log(`${all.length} scenes, ${requests} requests, ${differ.size} scenes differ in ${found.length} places, ${Math.round((Date.now() - began) / 1000)} s`);
  process.exit(all.length === 0 ? 2 : found.length > 0 ? 1 : 0);
}
