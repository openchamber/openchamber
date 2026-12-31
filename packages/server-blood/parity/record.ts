// Writes the requests of the daily check with the answers of the old server.
//   bun record.ts <group> <catalog.json> <state.json> <cases.jsonl> [search result.json ...]
// Requests that need OpenCode stay out: the daily check runs without it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Pair } from './compare.ts';
import { decode, groups, valueTable, wrapCount, type Act, type Call, type Catalog, type Json } from './model.ts';
import type { Server } from './stand.ts';

const [name = '', catalogPath = '', statePath = '', out = '', ...results] = process.argv.slice(2);
const group = groups[name];
if (!group || !out) throw new Error('Usage: record.ts <group> <catalog.json> <state.json> <cases.jsonl> [result.json ...]');
const catalog: Catalog = await Bun.file(catalogPath).json();
const { servers } = await Bun.file(statePath).json() as { servers: Server[] };
const old = servers[0] as Server;
const pair = new Pair(group, catalog, [old]);
const table = valueTable(catalog);
const local = group.routes.map((route, r) => ({ route, r })).filter(({ route }) => !route.upstream);
const act = (r: number, more: Partial<Act> = {}): Act => ({ r, q: 0, p: 0, a: 0, w: 0, f: [], ...more });
const read = (call: Act): Act[] => {
  const path = group.routes[call.r]?.path;
  const back = group.routes.findIndex((route) => route.method === 'GET' && route.path === path);
  return group.routes[call.r]?.method === 'GET' || back < 0 ? [call] : [call, act(back, { p: call.p })];
};
const plans: Act[][] = [];
for (const { route, r } of local) {
  const queries = 1 + Object.values(route.query ?? {}).reduce((sum, list) => sum + list.length, 0);
  const values = Math.max(1, ...Object.values(route.params ?? {}).map((list) => list.length));
  for (let q = 0; q < queries; q += 1) plans.push(read(act(r, { q })));
  for (let p = 1; p < values; p += 1) plans.push(read(act(r, { p })));
  for (let a = 1; a < 5; a += 1) plans.push(read(act(r, { a })));
  if (route.method !== 'GET') for (let w = 1; w < Math.min(15, wrapCount); w += 1) plans.push([act(r, { w })]);
  // Change one and look at another: an answer must be about the one that was asked.
  const reader = group.routes.findIndex((item) => item.method === 'GET' && item.path === route.path);
  if (route.method !== 'GET' && values > 1 && reader >= 0) for (let v = 0; v < 12; v += 1) plans.push([act(r, { f: [{ k: 0, v }] }), act(reader, { p: 1 }), act(reader)]);
  if (route.body === 'schema') for (let v = 0; v < (catalog.bodies[`${route.method} ${route.path}`]?.length ?? 0); v += 1) plans.push(read(act(r, { f: [{ k: 0, v }] })));
  if (route.body === 'fields') {
    // Values the server keeps travel together, an ignored one goes alone: the new server may refuse the whole request over it.
    const kept = (k: number, nth: number) => { const key = catalog.keys[k] ?? ''; return (table[key] ?? []).map((_, v) => v).filter((v) => !catalog.ignored[key]?.includes(v))[nth]; };
    for (let nth = 0; nth < 6; nth += 1) for (let from = 0; from < catalog.keys.length; from += 10) {
      const f = Array.from({ length: 10 }, (_, i) => ({ k: from + i, v: kept(from + i, nth) })).filter((item): item is { k: number; v: number } => item.k < catalog.keys.length && item.v !== undefined);
      if (f.length > 0) plans.push(read(act(r, { f })));
    }
    // One setting alone, so a refused neighbour cannot hide it.
    for (let k = 0; k < catalog.keys.length; k += 1) { const v = kept(k, 1) ?? kept(k, 0); if (v !== undefined) plans.push([act(r, { f: [{ k, v }] })]); }
    // A setting that takes some words and not any word is a list of choices: every choice counts.
    for (const [k, key] of catalog.keys.entries()) {
      const list = table[key] ?? [];
      const takes = (v: number) => !catalog.ignored[key]?.includes(v);
      if (takes(list.indexOf('x'))) continue;
      for (const [v, value] of list.entries()) if (typeof value === 'string' && takes(v)) plans.push([act(r, { f: [{ k, v }] })]);
    }
    for (let k = 0; k < catalog.keys.length; k += 3) { const v = catalog.ignored[catalog.keys[k] ?? '']?.[(k / 3) % 4]; if (v !== undefined) plans.push([act(r, { f: [{ k, v }] })]); }
  }
}
// A few long mixed sequences. The numbers are fixed, so a new recording asks the same.
let seed = 20261231;
const roll = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % max; };
for (let i = 0; i < 40; i += 1) plans.push(Array.from({ length: 8 }, () => {
  const { r } = local[roll(local.length)] as { r: number };
  const f = Array.from({ length: 1 + roll(5) }, () => ({ k: roll(catalog.keys.length), v: roll(200) })).filter(({ k, v }) => { const key = catalog.keys[k] ?? ''; return !catalog.ignored[key]?.includes(v % (table[key]?.length ?? 1)); });
  return act(r, { q: roll(3) === 0 ? roll(9) : 0, p: roll(5), f });
}));
const sequences: Call[][] = plans.map((plan) => plan.map((item) => decode(group, catalog, table, item)));
for (const result of results) for (const cause of JSON.parse(readFileSync(result, 'utf8')).causes) {
  const calls = cause.calls as Call[];
  if (calls.every((call) => !group.routes.find((route) => `${route.method} ${route.path}` === call.route)?.upstream)) sequences.push(calls);
}
// Most answers are the same long document with one field changed. Keep only what differs from the first.
type Doc = Record<string, Json>;
const isDoc = (value: Json | undefined): value is Doc => typeof value === 'object' && value !== null && !Array.isArray(value);
const base: Doc = {};
const shorter = (place: string, value: Json): Json => {
  if (!isDoc(value) || Object.keys(value).length < 20) return value;
  const first = (base[place] ??= value) as Doc;
  return { like: place, with: Object.fromEntries(Object.entries(value).filter(([key, item]) => !Bun.deepEquals(item, first[key]))), without: Object.keys(first).filter((key) => !Object.hasOwn(value, key)) };
};
const lines = [JSON.stringify({ group: name, old: 'packages/web at ee5b826bb2', state: catalog.baseline })];
const seen = new Set<string>();
let requests = 0;
for (const calls of sequences) {
  // Another method on these paths belongs to OpenCode.
  if (calls.some((call) => call.method !== call.route.split(' ')[0])) continue;
  const key = JSON.stringify(calls.map(({ method, target, auth, headers, body }) => [method, target, auth, headers, body]));
  if (seen.has(key)) continue;
  seen.add(key);
  // The id comes from the requests, so a new recording keeps the accepted list valid.
  await pair.reset();
  const steps: Json[] = [];
  for (const [i, call] of calls.entries()) {
    const { reply, files } = await pair.ask(old, call);
    const step: Record<string, Json> = { id: `${Bun.hash.crc32(key).toString(16).padStart(8, '0')}.${i + 1}`, method: call.method, target: call.target, auth: call.auth, type: call.headers['content-type'] ?? '', body: call.body,
      status: reply.status, replyType: reply.headers['content-type'] ?? '' };
    // An error page of Express names files of this machine.
    if (reply.text) step.text = /^<!doctype/i.test(String(reply.body)) ? '<error page>' : reply.body; else step.json = shorter('answer', reply.body);
    if (call.method !== 'GET') step.files = Object.fromEntries(Object.entries(files).filter(([file]) => group.state.includes(file)).map(([file, content]) => [file, shorter(file, content)]));
    steps.push(step);
    requests += 1;
    // Nothing changed, so there is nothing to read back.
    if (reply.status >= 400 && calls.length > 1) break;
  }
  lines.push(JSON.stringify(steps));
}
lines[0] = JSON.stringify({ ...JSON.parse(lines[0] as string), base });
writeFileSync(out, `${lines.join('\n')}\n`);
if (existsSync(out)) console.log(`${lines.length - 1} sequences, ${requests} requests, ${Math.round(readFileSync(out).length / 1024)} KiB`);
