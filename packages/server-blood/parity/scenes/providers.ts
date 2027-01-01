// Every provider with its good answers, each answer broken in every field, and every refusal.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import type { Answer, Scene } from '../scenes.ts';

type Entry = { id: string; integrationID: string; label?: Json; active: boolean; value: Record<string, Json> };
type Provider = { credentials?: Entry[]; files?: Record<string, Json>; variants: { name: string; answers: Record<string, Answer>; credentials?: Entry[]; files?: Record<string, Json> }[] };
export type Book = Record<string, Provider>;
export const book = JSON.parse(readFileSync(path.join(import.meta.dir, 'providers.json'), 'utf8')) as Omit<Book, 'resets'> & { resets: Book; gift: Provider; consoleBudgets: { limits: Json } };

// Cooldowns and kept readings belong to one login, so every scene signs in with its own.
// Another run must not meet the readings of the last one.
// The daily check repeats its requests to a new server.
let number = process.env.RUN ? 0 : Math.floor(Date.now() / 1000) % 1e7 * 100;
export const own = (scene: Scene): Scene => JSON.parse(JSON.stringify(scene).replaceAll('invented', `invented${number += 1}`)) as Scene;
export const credentials = (entries: Entry[]) => ({ 'GET /api/credential': { json: { data: entries } } });
export const noFiles = { 'home/.claude/.credentials.json': null, 'home/.codex/auth.json': null, 'data/quota/cursor.json': null, 'data/quota/exe-dev.json': null, 'data/quota/zenmux.json': null };

const isObject = (value: Json | undefined): value is { [key: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value);
// Kinds of value a provider could really send. JavaScript makes odd dates and names of the rest.
const instead: Json[] = [null, '', 0, '12.5', 'x', 0.1 + 0.2, 99.995];
const moment = /(at|end|until|time|date|reset\w*|expires?\w*|exponent)$/i;
// Every answer that differs in one field: gone, or something else in its place.
export function broken(value: Json, depth = 0): { at: string; value: Json }[] {
  if (depth > 7) return [];
  if (Array.isArray(value)) return [{ at: '[] emptied', value: [] }, ...value.slice(0, 3).flatMap((item, i) => [
    ...broken(item, depth + 1).map((one) => ({ at: `[${i}]${one.at}`, value: value.with(i, one.value) })), { at: `[${i}] null`, value: value.with(i, null) }])];
  if (!isObject(value)) return instead.filter((other) => other !== value).map((other) => ({ at: ` ${JSON.stringify(other)}`, value: other }));
  const out: { at: string; value: Json }[] = [];
  for (const key of Object.keys(value)) {
    const { [key]: inner, ...rest } = value;
    out.push({ at: `.${key} gone`, value: rest });
    if (isObject(inner) || Array.isArray(inner)) for (const other of [null, {}, []] as Json[]) out.push({ at: `.${key} ${JSON.stringify(other)}`, value: { ...value, [key]: other } });
    out.push(...broken(inner as Json, depth + 1).filter((one) => !(moment.test(key) && / ("12.5"|0.30000000000000004|99.995)$/.test(one.at))).map((one) => ({ at: `.${key}${one.at}`, value: { ...value, [key]: one.value } })));
  }
  return out;
}
const soon = (seconds: number) => Date.now() + seconds * 1000;
export const refusals: [string, Answer][] = [
  ...[201, 204, 400, 401, 402, 403, 404, 408, 429, 500, 503].map((status): [string, Answer] => [`status ${status}`, { status, json: { error: { type: 'x', message: 'Said the provider' }, message: 'Said the provider', msg: 'Said the provider' } }]),
  ['a redirect', { status: 302, headers: { location: 'https://elsewhere.example.com/' } }],
  ['a refusal by access', { status: 401, json: { error: { type: 'rejected_by_access_enforcement' } } }],
  ['a limit with seconds', { status: 429, headers: { 'retry-after': '120' }, json: {} }], ['a limit with a date', { status: 429, headers: { 'retry-after': new Date(soon(600)).toUTCString() }, json: {} }],
  ['a limit with nonsense', { status: 429, headers: { 'retry-after': 'later' }, json: {} }],
  ['not JSON', { text: '<html>' }], ['an empty body', { text: '' }], ['null', { json: null }], ['a list', { json: [] }], ['a string', { json: 'x' }], ['an empty object', { json: {} }], ['a cut line', { drop: true }],
];

export const scenesOf = (id: string): Scene[] => {
  const provider = book[id];
  if (!provider) throw new Error(`No provider ${id}`);
  const out: Scene[] = [];
  for (const variant of provider.variants) {
    const entries = variant.credentials ?? provider.credentials ?? [];
    const files = { ...noFiles, ...provider.files, ...variant.files };
    // Asked twice: the second answer shows what the first one left behind.
    const add = (name: string, answers: Record<string, Answer>) => out.push(own({ name: `${id}, ${variant.name}: ${name}`, core: credentials(entries), files, world: answers, steps: [{ target: `/api/quota/${id}` }, { target: `/api/quota/${id}` }] }));
    add('good', variant.answers);
    for (const [request, answer] of Object.entries(variant.answers)) {
      const short = request.replace(/^(\w+) https:\/\//, '$1 ');
      for (const [name, refusal] of refusals) add(`${short} ${name}`, { ...variant.answers, [request]: refusal });
      if (answer.json !== undefined) for (const one of broken(answer.json)) add(`${short} ${one.at}`, { ...variant.answers, [request]: { ...answer, json: one.value } });
    }
  }
  return out;
};
const chosen = process.env.PROVIDER?.split(',') ?? Object.keys(book).filter((id) => Array.isArray(book[id]?.variants) && !['resets', 'gift', 'consoleBudgets'].includes(id));
const all = chosen.flatMap(scenesOf);
// The daily check takes the good answer of every provider, each kind of refusal somewhere, and a broken field here and there.
export default process.env.RUN ? all.filter((scene, i) => / good$/.test(scene.name) || i % 37 === 0) : all;
