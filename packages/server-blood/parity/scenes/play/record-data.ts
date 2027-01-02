import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json } from '../types.ts';
import { isObject, type JsonObject } from './json.ts';

export const extraQuietData = new Set(['project-identities.json']);

const arrayValue = (value: Json[], key: string): Json | undefined => {
  if (key === 'length') return value.length;
  const index = Number(key);
  if (String(index) !== key) return undefined;
  return value[index];
};

const numberedValue = (value: Json[] | JsonObject, key: string): Json | undefined => {
  if (Array.isArray(value)) return value[Number(key)];
  const name = String(Number(key));
  return value[name];
};

const propertyValue = (value: Json[] | JsonObject, key: string): Json | undefined => Array.isArray(value) ? arrayValue(value, key) : value[key];

export const ownPart = (before: Json | undefined, after: Json): Json => {
  if (!isObject(after)) return after;
  const old: JsonObject = isObject(before) ? before : {};
  const out: JsonObject = {};
  for (const [field, value] of Object.entries(after)) {
    if (field === 'revision' || field === 'updatedAt') continue;
    if (!value || typeof value !== 'object') { out[field] = value; continue; }
    const fieldBefore = old[field];
    const was: Json[] | JsonObject = Array.isArray(fieldBefore) ? fieldBefore : isObject(fieldBefore) ? fieldBefore : [];
    const list = Array.isArray(value);
    const known = new Set(Object.values(was).map((item) => JSON.stringify(item)));
    const added = list ? value.filter((item) => !known.has(JSON.stringify(item)))
      : Object.entries(value).filter(([key, item]) => JSON.stringify(propertyValue(was, key)) !== JSON.stringify(item)).map(([, item]) => item);
    const gone = Object.keys(was).filter((key) => list ? !value.some((item) => JSON.stringify(item) === JSON.stringify(numberedValue(was, key))) : !Object.hasOwn(value, key)).length;
    if (added.length > 0 || gone > 0) out[field] = { added, gone };
  }
  return out;
};

export const rawData = (server: Server, name: string): Json | undefined => {
  try { return parse(readFileSync(path.join(server.dir, 'data', name), 'utf8')).value; } catch { return undefined; }
};

export const settled = async (server: Server): Promise<void> => {
  const file = path.join(server.dir, 'data', 'git-worktree-bootstrap.json');
  for (let i = 0; i < 100; i += 1) {
    if (!existsSync(file) || !/"status":\s*"pending"/.test(readFileSync(file, 'utf8'))) return;
    await Bun.sleep(50);
  }
};
