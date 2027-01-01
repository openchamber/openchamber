// Plays scenes to every server of a stand and names what Blood does differently.
//   bun scenes.ts <scenes file> <old|blood> <out.json> <state.json ...>
// A scene is a small world: what OpenCode and the providers answer, which files the profile and the
// home hold, and the requests. Random requests hardly ever meet a login, a provider and its answer at
// once, so these groups list them. The requests go to the two old servers too: what they disagree
// about is noise. Needs a stand started with --world.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { calm, parse, quietFiles, quietHeaders } from './compare.ts';
import type { Json } from './model.ts';
import type { Server } from './stand.ts';
import type { Scene as Core } from './stub.ts';
import { stamps, unseal } from './unseal.ts';

export type Answer = { status?: number; json?: Json; text?: string; base64?: string; headers?: Record<string, string>; wait?: number; drop?: boolean };
export type Step = { method?: string; target: string; auth?: 'owner' | 'none' | 'device' | 'hub'; headers?: Record<string, string>; body?: Json; raw?: string;
  // Events OpenCode sends before the request, and how long to let the server work afterwards.
  events?: Json[]; settle?: number; blind?: boolean;
  // Sends the browser's session beside another sign-in.
  both?: boolean; core?: Core; world?: Record<string, Answer | Answer[]>;
  // Several requests at once. They are one step, compared in the order given.
  together?: Step[] };
export type Scene = { name: string; core?: Core; world?: Record<string, Answer | Answer[]>; files?: Record<string, Json>; steps: Step[];
  // What a neighbour of this group does meanwhile: requests to OpenCode and files by this pattern.
  skip?: string;
  // Listens to /api/notifications/stream meanwhile.
  listen?: boolean;
  // The sessions of this scene. What a server still does about the sessions of the last one is not compared.
  mine?: string };
type Seen = { answers: Json; asked: Json; core: Json; files: Json; heard?: Json };
export type Difference = { scene: string; place: string; old: string; now: string };

const wide = Number(process.env.WIDE ?? 220);
const brief = (value: Json | undefined) => { const text = value === undefined ? 'nothing' : JSON.stringify(value); return text.length > wide ? `${text.slice(0, wide)}…` : text; };
// Seconds left move between two requests. Everything else has to match.
const loose = /\.(resetAfterSeconds|retryAfter|windowSeconds)$/;
export function compare(at: string, old: Json | undefined, now: Json | undefined, out: [string, string, string][] = []) {
  if (old === now) return out;
  if (typeof old === 'number' && typeof now === 'number' && (loose.test(at) ? Math.abs(old - now) <= 3 : Math.abs(old - now) <= Math.abs(old) * 1e-12)) return out;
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
const quietCore = (line: string) => /^GET \/api\/(info|event|plugin|location|session|session\/active|health|experimental\/automation|project)(\?|$)/.test(line);

// A paired phone and a paired computer, issued once on each server.
const clients = new Map<string, Promise<string>>();
const ids = new Map<string, string>();
const ordered = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => (item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([x], [y]) => (x < y ? -1 : 1))) : item));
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
    if (content === null) { rmSync(file, { force: true }); continue; }
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content), { mode: 0o600 });
  }
  const set = async (core: Core | undefined, world: Scene['world']) => Promise.all([
    core && fetch(server.stub, { method: 'PUT', body: JSON.stringify(core) }), world && fetch(server.world ?? '', { method: 'PUT', body: JSON.stringify(world) })]);
  await set(scene.core ?? {}, scene.world ?? {});
  const heard: Json[] = [];
  const end = new AbortController();
  if (scene.listen) {
    const stream = await fetch(`${server.url}/api/notifications/stream`, { headers: { cookie: server.cookie, origin: server.url, accept: 'text/event-stream' }, signal: end.signal });
    void (async () => {
      let text = '';
      const decoder = new TextDecoder();
      for await (const chunk of stream.body as unknown as AsyncIterable<Uint8Array>) {
        text += decoder.decode(chunk, { stream: true });
        const parts = text.split('\n\n');
        text = parts.pop() ?? '';
        for (const part of parts) if (!/settings-changed|session-statuses-ready/.test(part)) heard.push(calm(parse(part.replace(/^data: /, '')).value, server));
      }
    })().catch(() => {});
    await Bun.sleep(150);
  }
  const before = walk(data);
  await Promise.all([fetch(server.stub), fetch(server.world ?? '')]);
  // The mark of an account is a secret of each server. A later step gives it back as `<account>`.
  let account = '';
  const ask = async (step: Step): Promise<Json> => {
    if (step.core || step.world) await set(step.core, step.world);
    if (step.events) await fetch(`${server.stub}/events`, { method: 'POST', body: JSON.stringify(step.events) });
    if (!step.target) { await Bun.sleep(step.settle ?? 0); return null; }
    const headers: Record<string, string> = { origin: server.url, 'sec-fetch-site': 'same-origin', 'accept-encoding': 'identity', ...step.headers };
    if (step.auth === 'device' || step.auth === 'hub') headers.authorization = `Bearer ${await client(server, step.auth)}`;
    if (step.both || !step.auth || step.auth === 'owner') headers.cookie = server.cookie;
    const init: RequestInit = { method: step.method ?? 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(40_000) };
    if (step.body !== undefined) { init.body = JSON.stringify(step.body).replace('<account>', account); headers['content-type'] ??= 'application/json'; }
    if (step.raw !== undefined) init.body = step.raw;
    let reply: Json;
    try {
      const answer = await fetch(server.url + step.target.replace('<device>', ids.get(`${server.url} device`) ?? ''), init);
      const shown: Record<string, Json> = {};
      for (const [name, value] of answer.headers) if (!(name in quietHeaders)) shown[name] = name === 'etag' ? '<etag>' : calm(value, server);
      reply = { status: answer.status, headers: shown, body: calm(parse(pages(await answer.text()).replace(/("account":")([0-9a-f]{32,64})"/, (_, head, mark) => { account = mark as string; return `${head}<account>"`; })).value, server) };
    } catch (error) { reply = `no answer: ${error instanceof Error ? error.name : 'unknown'}`; }
    if (step.blind) reply = (reply as { status: number }).status;
    if (step.settle) await Bun.sleep(step.settle);
    return reply;
  };
  const answers: Json[] = [];
  for (const step of scene.steps) answers.push(step.together ? await Promise.all(step.together.map(ask)) : await ask(step));
  end.abort();
  const asked = await (await fetch(server.world ?? '')).json() as { method: string; url: string; headers: Record<string, string>; body: string }[];
  // Blood's client asks once more when the line is cut in the middle of a GET.
  const cut = JSON.stringify([scene.world, scene.steps]).includes('"drop":true');
  const core = await (await fetch(server.stub)).json() as { method: string; path: string; body: string }[];
  const skip = scene.skip ? new RegExp(scene.skip) : null;
  const ours = (text: string) => !scene.mine || !text.includes('ses_') || text.includes(scene.mine);
  const files: Record<string, Json> = {};
  const after = walk(data);
  for (const [name, mark] of Object.entries(after)) if (before[name] !== mark && !skip?.test(name)) files[name] = { mode: mark.split(':')[3] ?? '', content: calm(parse(readFileSync(path.join(data, name), 'utf8')).value, server) };
  for (const name of Object.keys(before)) if (!(name in after)) files[name] = 'removed';
  // The session of the browser is a secret of each server. Push registrations go by its hash.
  const token = server.cookie.slice(server.cookie.indexOf('=') + 1).split(';')[0] ?? '';
  const key = createHash('sha256').update(token).digest('hex');
  const hide = (text: string) => marks.reduce((all, [mark, name]) => all.replaceAll(mark, name), text)
    .replace(/(\\"at\\":)\d{13}/g, '$1\\"<now ms>\\"')
    .replace(/plugin-([0-9a-f]{16})/g, (whole, tag) => (pluginTags.includes(tag as string) ? whole : 'plugin-<random>'));
  const plain = (value: Json) => JSON.parse(hide(JSON.stringify(value)).replaceAll(token, '<session>').replaceAll(key, '<session hash>').replaceAll(uuid, '<uuid>').replace(moment, (text) => (Math.abs(Number(text) - Date.now()) < 300_000 ? '<now>' : text))) as Json;
  return { answers: plain(answers), asked: plain(asked.filter((item) => ours(item.body) && !skip?.test(`${item.method} ${item.url}`)).map(unseal).map(phones)
      .filter((item, i, all) => !cut || item.request.startsWith('POST') || all.findIndex((one) => one.request === item.request) === i)
      // Requests that run at once arrive in any order.
      .sort((x, y) => (ordered(x) < ordered(y) ? -1 : 1))),
    // Blood reads the logins again after an answer, to be sure it still belongs to them.
    core: plain(core.filter((item, i) => item.path !== '/api/credential' || item.method !== 'GET' || core.findIndex((one) => one.path === item.path && one.method === 'GET') === i).map((item) => `${item.method} ${item.path}${item.body && ` ${item.body}`}`).filter((line) => !quietCore(line) && !skip?.test(line) && ours(line)).sort()), files: plain(stamps(files)), ...(scene.listen ? { heard: plain(heard.filter((item) => ours(JSON.stringify(item)))) } : {}) };
}

// Several differences of a scene with one shape are one place: indexes say nothing.
const place = (at: string) => at.replaceAll(/\[\d+\]/g, '[]').replace(/\.(windows|models)\.[^.]+/g, '.$1.*');

if (import.meta.main) {
  const [file = '', target = '', out = '', ...states] = process.argv.slice(2);
  if (states.length === 0) throw new Error('Usage: scenes.ts <scenes file> <old|blood> <out.json> <state.json ...>');
  const only = process.env.SCENE ? new RegExp(process.env.SCENE) : null;
  const every = Number(process.env.EVERY ?? 1);
  const all = ((await import(path.resolve(file))).default as Scene[]).filter((scene, i) => (!only || only.test(scene.name)) && (i % every === 0 || / good$/.test(scene.name)));
  const began = Date.now();
  const found: Difference[] = [];
  const noise: Record<string, number> = {};
  const record: { scene: Scene; old: Seen }[] = [];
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
      record.push({ scene, old: first });
      const shaky = compare('', first, seen[1]).map(([at]) => at);
      for (const at of shaky) noise[place(at)] = (noise[place(at)] ?? 0) + 1;
      const diffs = target === 'old' ? compare('', first, seen[1]) : compare('', first, seen[2]).filter(([at]) => !shaky.includes(at));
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

