import { machines } from './groups/machines.ts';
import { settings } from './groups/settings.ts';
import { signin, signinOpen } from './groups/signin.ts';
import { roles } from './fixtures.ts';
import { bodiesOf, candidates } from './values.ts';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
// `upstream`: the reads of OpenCode this address makes. Other reads belong to background work.
export type Route = { method: string; path: string; query?: Record<string, string[]>; params?: Record<string, string[]>; body?: 'fields' | 'schema'; upstream?: string[];
  // Old source that answers it. `file@handler` counts only the registration of this method and path in the file.
  code: string[] };
export type Group = { name: string; sources: string[]; registry?: string; state: string[]; routes: Route[];
  // Roles and frames this group exercises. Left out, settings keeps its first five roles and the plain frame.
  auths?: string[]; frames?: string[];
  // How to look at a state file, so that one setting has one name in every place.
  view?: (file: string, content: Json) => Json;
  // Extra state files and their content, seeded before every server starts.
  seed?: (password: string) => Record<string, string>;
  // Requests kept out of automatic sending, with the reason.
  excluded?: string[] };
export const groups: Record<string, Group> = { machines, settings, signin, 'signin-open': signinOpen };

// What the search needs to know about one group, prepared once by prepare.ts.
export type Catalog = { keys: string[]; values: Record<string, Json[]>; bodies: Record<string, Json[]>; schemas: number; background: string[]; ignored: Record<string, number[]>; baseline: Record<string, string> };

// Small numbers only: tear shrinks them to 0, and entry 0 is the simplest value.
export type Act = { r: number; q: number; p: number; a: number; w: number; f: { k: number; v: number }[]; fr?: number };
export type Call = { method: string; route: string; target: string; auth: string; frame?: string; headers: Record<string, string>; body: string | null; fields: string[]; shape: string; odd: boolean };

export const defaultAuths = ['owner', 'none', 'wrong cookie', 'foreign origin', 'no origin'];
export const auths = [...roles];
// Requests that break the frame around the body, not the values inside it.
// The first word groups them: every body without a JSON type is one way of asking.
const wraps: [string, (body: string) => { body: string | null; type?: string; method?: string }][] = [
  ['plain', (body) => ({ body, type: 'application/json' })],
  ['no JSON type', () => ({ body: null })],
  ['empty body', () => ({ body: '', type: 'application/json' })],
  ['null', () => ({ body: 'null', type: 'application/json' })],
  ['array', () => ({ body: '[]', type: 'application/json' })],
  ['string', () => ({ body: '"x"', type: 'application/json' })],
  ['number', () => ({ body: '7', type: 'application/json' })],
  ['cut off', (body) => ({ body: body.slice(0, -1), type: 'application/json' })],
  ['trailing text', (body) => ({ body: `${body}x`, type: 'application/json' })],
  ['byte order mark', (body) => ({ body: `\ufeff${body}`, type: 'application/json' })],
  ['key twice', (body) => ({ body: body === '{}' ? '{"a":1,"a":2}' : `${body.slice(0, -1)},${body.slice(1)}`, type: 'application/json' })],
  ['prototype key', (body) => ({ body: `{"__proto__":{"a":1}${body === '{}' ? '' : ','}${body.slice(1)}`, type: 'application/json' })],
  ['no JSON type', (body) => ({ body, type: 'text/plain' })],
  ['no JSON type', (body) => ({ body, type: '' })],
  ['charset', (body) => ({ body, type: 'application/json; charset=utf-8' })],
  ['a method the address does not have', (body) => ({ body, type: 'application/json', method: 'PATCH' })],
  ['a method the address does not have', () => ({ body: null, method: 'DELETE' })],
  ['a method the address does not have', (body) => ({ body, type: 'application/json', method: 'POST' })],
];

const pick = <T>(list: T[], at: number): T | undefined => (list.length ? list[at % list.length] : undefined);
export const wrapCount = wraps.length;

export function valueTable(catalog: Catalog) {
  return Object.fromEntries(catalog.keys.map((key) => [key, candidates(catalog.values[key] ?? [])]));
}
export { bodiesOf };

export function decode(group: Group, catalog: Catalog, table: Record<string, Json[]>, act: Act, avoid: ReadonlySet<string> = new Set()): Call {
  const route = pick(group.routes, act.r) as Route;
  const wrap = pick(wraps, act.w) as (typeof wraps)[number];
  let target = route.path;
  let shape = '';
  for (const [name, list] of Object.entries(route.params ?? {})) {
    const value = pick(list, act.p) ?? '';
    target = target.replace(`{${name}}`, value.includes('%') ? value : encodeURIComponent(value));
    if (/%2F/i.test(value)) shape = `an encoded slash in {${name}}`;
    else if (/^(%20)+$/.test(value)) shape = `a blank {${name}}`;
  }
  // q = 0 sends no query. Then every parameter alone, one value after another.
  const queries = ['', ...Object.entries(route.query ?? {}).flatMap(([name, list]) => list.map((value) => `?${name}=${encodeURIComponent(value)}`))];
  target += pick(queries, act.q) ?? '';
  const fields: string[] = [];
  let ignored = false;
  let body = '{}';
  if (route.body === 'fields') {
    const value: Record<string, Json> = {};
    for (const { k, v } of act.f) {
      const key = pick(catalog.keys, k) ?? 'x';
      if (Object.hasOwn(value, key)) continue;
      const list = table[key] ?? [];
      const at = list.length ? v % list.length : 0;
      if (avoid.has(`${key}:${at}`)) continue;
      value[key] = list[at] ?? null;
      fields.push(key);
      if (catalog.ignored[key]?.includes(at)) ignored = true;
    }
    body = JSON.stringify(value);
  } else if (route.body === 'schema') {
    body = JSON.stringify(pick(catalog.bodies[`${route.method} ${route.path}`] ?? [], act.f[0]?.v ?? 0) ?? {});
  }
  const [name, make] = wrap;
  const framed = route.method === 'GET' ? (act.w % wraps.length >= 15 ? make(body) : { body: null }) : make(body);
  const headers: Record<string, string> = {};
  if (framed.type) headers['content-type'] = framed.type;
  const roleList = group.auths ?? defaultAuths;
  const auth = roleList[act.a % roleList.length] ?? 'owner';
  const frameList = group.frames ?? ['plain'];
  const frame = frameList[(act.fr ?? 0) % frameList.length] ?? 'plain';
  // One oddity names the request. A second one would only split the same cause.
  const framedOdd = route.method === 'GET' ? act.w % wraps.length >= 15 : name !== 'plain' && name !== 'charset';
  if (shape === '' && framedOdd) shape = route.body === 'fields' && ['key twice', 'prototype key'].includes(name) ? 'a value the old server ignores' : name;
  if (shape === '' && auth !== 'owner') shape = auth;
  if (shape === '' && route.body === 'fields' && fields.length > 0) shape = ignored ? 'a value the old server ignores' : 'values the old server saves';
  return { method: 'method' in framed && framed.method ? framed.method : route.method, route: `${route.method} ${route.path}`, target, auth, frame, headers, body: framed.body, fields, shape, odd: shape !== '' && !shape.startsWith('values the') };
}
export const show = (call: Call) => `${call.method} ${call.target}${call.frame && call.frame !== 'plain' ? ` in ${call.frame}` : ''}${call.auth === 'owner' ? '' : ` as ${call.auth}`}${call.body === null ? '' : ` ${call.body.length > 300 ? `${call.body.slice(0, 300)}… (${call.body.length})` : call.body}`}`;
