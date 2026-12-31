// Searches for differences until the time is up. tear finds one, shrinks it to
// the shortest sequence, the hunt works out which other symptoms have the same
// cause, and goes on with those switched off.
//   bun hunt.ts <group> <catalog.json> <result.json> <seconds> <server> <state.json ...>
import { spawn } from 'bun';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Pair, type Diff } from './compare.ts';
import { decode, groups, show, valueTable, type Act, type Call, type Catalog, type Json } from './model.ts';
import type { Server } from './stand.ts';

export type Cause = { title: string; steps: string[]; calls: Call[]; old: string; now: string; symptoms: string[]; keys: string[]; examples: Record<string, Json[]>; routes: string[]; replay: string };
export type Result = { group: string; server: string; seconds: number; requests: number; steps: number; sequences: number; causes: Cause[]; unstable: string[]; noise: Record<string, number>; routes: Record<string, { sent: number; statuses: Record<string, number>; differed: number }> };

const [name = '', catalogPath = '', out = '', time = '60', target = '', ...states] = process.argv.slice(2);
const group = groups[name];
if (!group || states.length === 0) throw new Error('Usage: hunt.ts <group> <catalog.json> <result.json> <seconds> <server> <state.json ...>');
const catalog: Catalog = await Bun.file(catalogPath).json();
const table = valueTable(catalog);
const chosen = target === 'b' ? ['a', 'b'] : ['a', 'b', target];
const load = async (file: string) => { const { servers } = await Bun.file(file).json() as { servers: Server[] }; return chosen.map((item) => servers.find((server) => server.name === item) as Server); };
const pair = new Pair(group, catalog, await load(states[0] as string));
const known = new Set<string>();
// `key:index` values left out of later requests: the new server refuses the whole request over them.
const avoid = new Set<string>();
const refusedValues = new Set<string>();
const causes: Cause[] = [];
const unstable: string[] = [];
// A finished run can be continued: its causes stay switched off.
if (process.env.PARITY_CONTINUE && existsSync(process.env.PARITY_CONTINUE)) {
  const last = JSON.parse(readFileSync(process.env.PARITY_CONTINUE, 'utf8')) as Result & { known: string[]; avoid: string[] };
  causes.push(...last.causes);
  for (const item of last.known) known.add(item);
  for (const item of last.avoid) avoid.add(item);
}
const stats = states.map((_, i) => `${out}.stats-${i}.jsonl`);
for (const file of stats) rmSync(file, { force: true });
const ends = Date.now() + Number(time) * 1000;
const began = Date.now();

const play = async (calls: Call[]) => {
  await pair.reset();
  let diffs: Diff[] = [];
  for (const call of calls) diffs = (await pair.step(call, known)).diffs;
  return diffs;
};
// A symptom without its key: "body .* nothing -> boolean".
const owner = (diff: Diff) => diff.key.replace(/ (saved at|per client|more)$/, '');
const family = (diff: Diff) => (diff.key ? diff.name.replace(`.${owner(diff)}`, '.*') : diff.name);
const changesKind = (diff: Diff) => { const [from, to] = diff.name.split(' ').slice(-3).filter((word) => word !== '->'); return from !== to; };

// One refused setting hides the others of its request. The new server alone answers
// in a millisecond, so ask it about each and keep those it takes.
async function taken(call: Call, body: Record<string, Json>): Promise<Record<string, Json>> {
  const server = pair.servers.at(-1) as Server;
  const send = async (part: Record<string, Json>) => { const answer = await fetch(server.url + call.target, { method: call.method, body: JSON.stringify(part), headers: { ...call.headers, cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin' } }); await answer.arrayBuffer(); return answer.ok; };
  if (await send(body)) return body;
  const out: Record<string, Json> = {};
  for (const [key, value] of Object.entries(body)) if (await send({ [key]: value })) out[key] = value;
  return out;
}

// Puts every other key in place of the one that differs, a few values each.
async function sameCause(calls: Call[], at: number, key: string, first: Diff[]): Promise<{ symptoms: string[]; keys: string[] }> {
  const call = calls[at] as Call;
  const wanted = new Set(first.filter((diff) => owner(diff) === key).map(family));
  const value = JSON.parse(call.body ?? '{}')[key] as Json;
  const seen = new Map<string, { shown: number; kept: number; exact: boolean; names: Set<string> }>();
  const rounds: ((k: string) => Json | undefined)[] = [() => value, ...Array.from({ length: 6 }, (_, i) => (k: string) => table[k]?.[i])];
  const sizes = 32;
  for (const [round, valueOf] of rounds.entries()) for (let from = 0; from < catalog.keys.length; from += sizes) {
    let body: Record<string, Json> = {};
    for (const k of catalog.keys.slice(from, from + sizes)) { const v = valueOf(k); if (v !== undefined && k !== 'outboundProxyUrl' && !refusedValues.has(`${k}:${JSON.stringify(v)}`)) body[k] = v; }
    body = await taken(call, body);
    if (Object.keys(body).length === 0) continue;
    await pair.reset();
    let step: Awaited<ReturnType<Pair['step']>> | undefined;
    for (const [i, item] of calls.entries()) step = await pair.step(i === at ? { ...item, body: JSON.stringify(body), fields: Object.keys(body) } : item, known);
    if (!step) continue;
    const kept = step.seen[0]?.reply.body;
    for (const k of Object.keys(body)) {
      const hits = step.diffs.filter((diff) => owner(diff) === k && wanted.has(family(diff)));
      const entry = seen.get(k) ?? { shown: 0, kept: 0, exact: false, names: new Set<string>() };
      if (hits.length > 0) { entry.shown += 1; if (round === 0) entry.exact = true; for (const hit of hits) entry.names.add(hit.name); }
      if (hits.length > 0 || kept && typeof kept === 'object' && !Array.isArray(kept) && Object.hasOwn(kept, k)) entry.kept += 1;
      seen.set(k, entry);
    }
  }
  const always = (k: string) => { const entry = seen.get(k); return entry !== undefined && entry.shown > 0 && entry.shown === entry.kept; };
  // A wrong date shows only where the value changed, so the value does not matter.
  const dated = first.every((diff) => diff.key.endsWith(' saved at'));
  const lost = first.some((diff) => owner(diff) === key && changesKind(diff));
  const keys = [...seen].filter(([k, entry]) => k === key || entry.shown > 0 && (dated || lost && always(key) ? always(k) : entry.exact)).map(([k]) => k).sort();
  return { keys, symptoms: keys.flatMap((k) => [...seen.get(k)?.names ?? []]) };
}

// The new server refuses a request over one value. Ask it alone about every value of that sort.
async function refused(call: Call, title: string): Promise<Record<string, Json[]>> {
  const server = pair.servers.at(-1) as Server;
  const status = Number(/(\d+)$/.exec(title)?.[1]);
  const ignores = title.includes('ignores');
  const todo = catalog.keys.flatMap((key) => (table[key] ?? []).map((value, v) => ({ key, value, v }))).filter(({ key, v }) => (catalog.ignored[key]?.includes(v) ?? false) === ignores && !avoid.has(`${key}:${v}`));
  const found: Record<string, Json[]> = {};
  let pairs = 0;
  const total = todo.length;
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let item = todo.pop(); item; item = todo.pop()) {
      const answer = await fetch(server.url + call.target, { method: call.method, body: JSON.stringify({ [item.key]: item.value }), headers: { ...call.headers, cookie: server.cookie, origin: server.url, 'sec-fetch-site': 'same-origin' } });
      await answer.arrayBuffer();
      if (answer.status === status) { avoid.add(`${item.key}:${item.v}`); refusedValues.add(`${item.key}:${JSON.stringify(item.value)}`); (found[item.key] ??= []).push(item.value); pairs += 1; }
    }
  }));
  console.log(`        ${pairs} of ${total} such values get ${status}`);
  return Object.fromEntries(Object.entries(found).sort(([x], [y]) => (x < y ? -1 : 1)));
}

type Failure = { name: string; acts: Act[]; replay: string };
async function round(seed: number): Promise<Failure[]> {
  const until = swept === 0 && group?.routes.some((route) => route.body === 'fields') ? began + (ends - began) / 3 + 1000 : ends;
  const left = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  return (await Promise.all(states.map(async (state, i) => {
    const run = `${out}.run-${i}.json`;
    const report = `${out}.tear-${i}.json`;
    writeFileSync(run, JSON.stringify({ state: path.resolve(state), catalog: path.resolve(catalogPath), group: name, known: [...known], avoid: [...avoid], stats: path.resolve(stats[i] as string), servers: chosen }));
    rmSync(report, { force: true });
    const child = spawn(['tear', 'test', path.join(import.meta.dir, 'parity.tear.ts'), '--runs', '100000', '--time', `${left}s`, '--seed', String(seed * 100 + i), '--max-trials', '80', '--json', '--out', report],
      { env: { ...process.env, PARITY: path.resolve(run) }, stdout: 'ignore', stderr: 'pipe' });
    const error = await new Response(child.stderr).text();
    const code = await child.exited;
    if (code === 0) return [];
    if (code !== 1 || !existsSync(report)) throw new Error(`tear stopped with ${code}: ${error.slice(0, 2000)}`);
    return failuresOf(JSON.parse(readFileSync(report, 'utf8')));
  }))).flat();
}
// The shrunk steps of a report, wherever this version of tear keeps them.
function failuresOf(report: unknown): Failure[] {
  const found: Failure[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== 'object') return;
    const item = node as { token?: string; replayToken?: string; kind?: { name?: string }; origin?: { operator?: string }; steps?: { step: Act }[] };
    if (item.kind?.name && Array.isArray(item.steps)) {
      found.push({ name: item.kind.name, acts: item.steps.map((step) => step.step), replay: item.token ?? item.replayToken ?? '' });
      return;
    }
    Object.values(node).forEach(visit);
  };
  visit(report);
  return [...new Map(found.toReversed().map((item) => [item.name, item])).values()].reverse();
}

// Chance does not reach every choice of every setting. Go once through all values
// the old server keeps, many settings in a request, and alone where a request is refused.
let swept = 0;
async function sweep(): Promise<Failure[]> {
  const r = group?.routes.findIndex((route) => route.body === 'fields') ?? -1;
  if (r < 0 || !group) return [];
  const found = new Map<string, Failure>();
  const kept = catalog.keys.map((key, k) => (table[key] ?? []).map((_, v) => ({ k, v })).filter(({ v }) => !catalog.ignored[key]?.includes(v) && !avoid.has(`${key}:${v}`)));
  const ask = async (f: Act['f']) => {
    const act: Act = { r, q: 0, p: 0, a: 0, w: 0, f };
    const call = decode(group, catalog, table, act, avoid);
    swept += 1;
    const { diffs, status, seen } = await pair.step(call, known);
    if (status !== seen.at(-1)?.reply.status && f.length > 1) {
      const fine = await taken(call, JSON.parse(call.body ?? '{}'));
      await pair.reset();
      const [left, refused] = [f.filter((item) => Object.hasOwn(fine, catalog.keys[item.k] ?? '')), f.filter((item) => !Object.hasOwn(fine, catalog.keys[item.k] ?? ''))];
      if (left.length > 0 && left.length < f.length) await ask(left);
      // Known refusals need no second look.
      if (refused[0] && ![...known].some((item) => item.includes('values the old server saves'))) await ask(refused.slice(0, 1));
      return;
    }
    for (const diff of diffs) {
      if (known.has(diff.name) || found.has(diff.name)) continue;
      const own = f.filter((item) => diff.key.startsWith(catalog.keys[item.k] ?? '?'));
      found.set(diff.name, { name: diff.name.replaceAll(/[^\x20-\x7e]/g, '?'), acts: [own.length > 0 ? { ...act, f: own.slice(0, 1) } : act], replay: '' });
    }
    if (diffs.length > 0) await pair.reset();
  };
  await pair.reset();
  for (let nth = 0; kept.some((list) => list.length > nth); nth += 1) {
    const now = kept.flatMap((list) => list[nth] ?? []);
    for (let from = 0; from < now.length; from += 24) await ask(now.slice(from, from + 24));
  }
  return [...found.values()];
}

for (let seed = 1; Date.now() < ends; seed += 1) {
  // Halfway most refusals are known, and the sweep can leave them out.
  const half = swept === 0 && Date.now() > began + (ends - began) / 3;
  for (const failure of half ? await sweep() : await round(seed)) {
    const ascii = (text: string) => text.replaceAll(/[^\x20-\x7e]/g, '?');
    if ([...known].some((item) => ascii(item) === failure.name)) continue;
    let calls = failure.acts.map((act) => decode(group, catalog, table, act, avoid));
    let diffs = await play(calls);
    // A difference that does not come back three times in a row is not one.
    const comes = async (list: Call[]) => { for (let i = 0; i < 2; i += 1) if (!(await play(list)).some((diff) => ascii(diff.name) === failure.name)) return false; return true; };
    const main = diffs.find((diff) => ascii(diff.name) === failure.name);
    if (!main || !await comes(calls)) { unstable.push(failure.name); console.log(`unstable  ${failure.name}`); if (unstable.filter((item) => item === failure.name).length > 2) known.add(failure.name); continue; }
    // tear shrinks numbers. Whole requests and keys can still be left over.
    for (let i = calls.length - 2; i >= 0; i -= 1) { const less = calls.toSpliced(i, 1); if ((await play(less)).some((diff) => diff.name === main.name)) calls = less; }
    for (const [i, call] of calls.entries()) for (const key of call.fields.length > 1 ? call.fields : []) {
      const { [key]: _gone, ...left } = JSON.parse(calls[i]?.body ?? '{}');
      const less = calls.with(i, { ...call, body: JSON.stringify(left), fields: Object.keys(left) });
      if ((await play(less)).some((diff) => diff.name === main.name)) calls = less;
    }
    diffs = await play(calls);
    const head = diffs.find((diff) => diff.name === main.name) ?? main;
    const tail = head.name.split(' ').slice(-3).join(' ');
    let related = diffs.filter((diff) => diff === head || head.key !== '' && diff.key === head.key || head.key !== '' && diff.name.endsWith(tail) && !diff.name.startsWith('header'));
    let keys = [...new Set(related.map((diff) => diff.key).filter(Boolean))];
    let examples: Record<string, Json[]> = {};
    const own = head.key.replace(/ (saved at|per client|more)$/, '');
    const at = calls.findIndex((call) => call.fields.includes(own) && !call.odd);
    if (at >= 0) { related = related.filter((diff) => diff.key.startsWith(own)); const more = await sameCause(calls, at, own, related); keys = more.keys; for (const item of more.symptoms) known.add(item); }
    const refusing = calls.at(-1);
    if (refusing && refusing.fields.length > 0 && /a value the old|values the old/.test(head.name)) { examples = await refused(refusing, head.name); keys = Object.keys(examples); }
    const symptoms = [...new Set(related.map((diff) => diff.name))];
    for (const item of symptoms) known.add(item);
    // The date of a save is written by one piece of code for every setting.
    const dated = / saved at .*$/.exec(head.name)?.[0];
    const twin = dated && causes.find((cause) => cause.title.endsWith(dated));
    if (twin) { twin.symptoms.push(...symptoms); twin.keys = [...new Set([...twin.keys, ...keys, own])].sort(); continue; }
    causes.push({ title: head.name, steps: calls.map(show), calls, old: head.old, now: head.now, symptoms, keys, examples, routes: [], replay: failure.replay });
    console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${head.name}${keys.length > 1 ? `  [${keys.length} keys]` : ''}\n        ${calls.map(show).join('\n        ')}\n        old ${head.old}\n        new ${head.now}`);
  }
}
const result: Result = { group: name, server: target, seconds: Math.round((Date.now() - began) / 1000), requests: swept * chosen.length, steps: swept, sequences: 0, causes, unstable, noise: {}, routes: {} };
for (const route of group.routes) result.routes[`${route.method} ${route.path}`] = { sent: 0, statuses: {}, differed: 0 };
const spread: Record<string, Set<string>> = {};
for (const file of stats) if (existsSync(file)) for (const line of readFileSync(file, 'utf8').trim().split('\n')) {
  const item = JSON.parse(line) as { route: string; status: number; sent: number; known: string[]; noise: string[] };
  const row = result.routes[item.route];
  if (!row) continue;
  row.sent += 1;
  row.statuses[item.status] = (row.statuses[item.status] ?? 0) + 1;
  if (item.known.length > 0) row.differed += 1;
  for (const symptom of item.known) (spread[symptom] ??= new Set()).add(item.route);
  result.steps += 1;
  result.requests += item.sent;
  for (const noise of item.noise) result.noise[noise] = (result.noise[noise] ?? 0) + 1;
}
for (const cause of causes) cause.routes = [...new Set(cause.symptoms.flatMap((symptom) => [...spread[symptom] ?? []]))].sort();
await Bun.write(out, JSON.stringify({ ...result, known: [...known], avoid: [...avoid] }, null, 2));
console.log(`${causes.length} causes, ${known.size} symptoms, ${unstable.length} unstable, ${swept} requests of the sweep, ${result.steps} steps, ${result.requests} requests in ${result.seconds} s, ${Math.round(result.requests / Math.max(1, result.seconds))} requests/s`);
if (result.steps + swept === 0) { console.error('Nothing was compared'); process.exit(2); }
process.exit(causes.length > 0 ? 1 : 0);
