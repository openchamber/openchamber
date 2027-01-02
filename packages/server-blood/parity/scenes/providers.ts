import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import type { Answer, Scene } from '../scenes.ts';

export type Entry = { id: string; integrationID: string; label?: Json; active: boolean; value: Record<string, Json> };
type Provider = { credentials?: Entry[]; files?: Record<string, Json>; variants: { name: string; answers: Record<string, Answer>; credentials?: Entry[]; files?: Record<string, Json> }[] };
export type Book = Record<string, Provider>;
type BookFile = Omit<Book, 'resets'> & { resets: Book; gift: Provider; consoleBudgets: { limits: Json } };
const kind = (value: Json): string => Object.prototype.toString.call(value);
const isObject = (value: Json): value is { [key: string]: Json } => kind(value) === '[object Object]';
const isString = (value: Json | undefined): value is string => value !== undefined && kind(value) === '[object String]';
const isNumber = (value: Json | undefined): value is number => value !== undefined && kind(value) === '[object Number]';
const isBoolean = (value: Json | undefined): value is boolean => value !== undefined && kind(value) === '[object Boolean]';
const isEntry = (value: Json): value is Entry => {
  if (!isObject(value)) return false;
  return isString(value.id) && isString(value.integrationID) && isBoolean(value.active) && isObject(value.value);
};
const isAnswer = (value: Json): value is Answer => {
  if (!isObject(value)) return false;
  if (value.status !== undefined && !isNumber(value.status)) return false;
  if (value.text !== undefined && !isString(value.text)) return false;
  if (value.base64 !== undefined && !isString(value.base64)) return false;
  if (value.headers !== undefined && (!isObject(value.headers) || !Object.values(value.headers).every(isString))) return false;
  if (value.wait !== undefined && !isNumber(value.wait)) return false;
  if (value.drop !== undefined && !isBoolean(value.drop)) return false;
  if (value.part !== undefined && !isBoolean(value.part)) return false;
  if (value.slow !== undefined && !isNumber(value.slow)) return false;
  if (value.cases !== undefined) {
    if (!Array.isArray(value.cases)) return false;
    if (!value.cases.every((one) => isObject(one) && isString(one.has) && isAnswer(one))) return false;
  }
  return true;
};
const isProvider = (value: Json): value is Provider => {
  if (!isObject(value)) return false;
  if (value.credentials !== undefined && (!Array.isArray(value.credentials) || !value.credentials.every(isEntry))) return false;
  if (value.files !== undefined && !isObject(value.files)) return false;
  if (!Array.isArray(value.variants)) return false;
  return value.variants.every((variant) => {
    if (!isObject(variant)) return false;
    if (!isString(variant.name) || !isObject(variant.answers)) return false;
    if (variant.credentials !== undefined && (!Array.isArray(variant.credentials) || !variant.credentials.every(isEntry))) return false;
    if (variant.files !== undefined && !isObject(variant.files)) return false;
    return Object.values(variant.answers).every(isAnswer);
  });
};
const isBook = (value: Json): value is Book => isObject(value) && Object.values(value).every(isProvider);
const isBookFile = (value: Json): value is BookFile => {
  if (!isObject(value)) return false;
  let resets = false, gift = false, consoleBudgets = false;
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'resets') { resets = isBook(entry); if (!resets) return false; }
    else if (key === 'gift') { gift = isProvider(entry); if (!gift) return false; }
    else if (key === 'consoleBudgets') { consoleBudgets = isObject(entry) && entry.limits !== undefined; if (!consoleBudgets) return false; }
    else if (!isProvider(entry)) return false;
  }
  return resets && gift && consoleBudgets;
};
const isScene = (value: Json): value is Scene & Json => {
  if (!isObject(value)) return false;
  if (!isString(value.name) || !Array.isArray(value.steps) || !value.steps.every(isObject)) return false;
  if (value.core !== undefined && !isObject(value.core)) return false;
  if (value.world !== undefined && !isObject(value.world)) return false;
  if (value.files !== undefined && !isObject(value.files)) return false;
  if (value.look !== undefined && (!Array.isArray(value.look) || !value.look.every(isString))) return false;
  if (value.skip !== undefined && !isString(value.skip)) return false;
  if (value.hush !== undefined && !isString(value.hush)) return false;
  if (value.listen !== undefined && !isBoolean(value.listen) && !isObject(value.listen)) return false;
  if (value.loose !== undefined && !isBoolean(value.loose)) return false;
  if (value.whole !== undefined && !isBoolean(value.whole)) return false;
  if (value.mine !== undefined && !isString(value.mine)) return false;
  return true;
};
const readBook = (): BookFile => {
  const value: Json = JSON.parse(readFileSync(path.join(import.meta.dir, 'providers.json'), 'utf8'));
  if (!isBookFile(value)) throw new Error('providers.json is not a provider book');
  return value;
};
export const book: BookFile = readBook();

let number = process.env.RUN ? 0 : Math.floor(Date.now() / 1000) % 1e7 * 100;
export const own = (scene: Scene): Scene => {
  const value: Json = JSON.parse(JSON.stringify(scene).replaceAll('invented', `invented${number += 1}`));
  if (!isScene(value)) throw new Error('Scene copy is not a scene');
  return value;
};
export const credentials = (entries: Entry[]) => ({ 'GET /api/credential': { json: { data: entries } } });
export const noFiles = { 'home/.claude/.credentials.json': null, 'home/.codex/auth.json': null, 'data/quota/cursor.json': null, 'data/quota/exe-dev.json': null, 'data/quota/zenmux.json': null };

const instead: Json[] = [null, '', 0, '12.5', 'x', 0.1 + 0.2, 99.995];
const oddValues: Json[] = [null, {}, []];
const moment = /(at|end|until|time|date|reset\w*|expires?\w*|exponent)$/i;
export function broken(value: Json, depth = 0): { at: string; value: Json }[] {
  if (depth > 7) return [];
  if (Array.isArray(value)) return [{ at: '[] emptied', value: [] }, ...value.slice(0, 3).flatMap((item, i) => [
    ...broken(item, depth + 1).map((one) => ({ at: `[${i}]${one.at}`, value: value.with(i, one.value) })), { at: `[${i}] null`, value: value.with(i, null) }])];
  if (!isObject(value)) return instead.filter((other) => other !== value).map((other) => ({ at: ` ${JSON.stringify(other)}`, value: other }));
  const out: { at: string; value: Json }[] = [];
  for (const key of Object.keys(value)) {
    const { [key]: inner, ...rest } = value;
    out.push({ at: `.${key} gone`, value: rest });
    if (isObject(inner) || Array.isArray(inner)) for (const other of oddValues) out.push({ at: `.${key} ${JSON.stringify(other)}`, value: { ...value, [key]: other } });
    out.push(...broken(inner, depth + 1).filter((one) => !(moment.test(key) && / ("12.5"|0.30000000000000004|99.995)$/.test(one.at))).map((one) => ({ at: `.${key}${one.at}`, value: { ...value, [key]: one.value } })));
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
export default process.env.RUN ? all.filter((scene, i) => / good$/.test(scene.name) || i % 37 === 0) : all;
