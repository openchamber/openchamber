import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parse } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json } from '../types.ts';
import { orElse } from './attempt.ts';
import { isObject, parseJson } from './json.ts';
import { normalizeDataValue, normalizeStringExtra, type SceneIds } from './normalize.ts';

const extraQuietData = new Set(['project-identities.json']);

export type StoreRecords = Map<string, Map<string, string>>;

export const createStoreRecords = (): StoreRecords => new Map();

export const rememberStores = (stores: StoreRecords, server: Server): void => {
  const seen = new Map<string, string>();
  const data = path.join(server.dir, 'data');
  for (const name of readdirSync(data)) if (name.endsWith('.json')) {
    const parsed = orElse(() => parseJson(readFileSync(path.join(data, name), 'utf8')), null);
    const records = isObject(parsed) ? parsed.records : undefined;
    if (records !== undefined && records !== null && typeof records === 'object') for (const [key, item] of Object.entries(records)) seen.set(`${name}\0${key}`, JSON.stringify(item));
  }
  stores.set(server.dir, seen);
};

const withoutOldRecords = (stores: StoreRecords, server: Server, name: string, value: Json): Json => {
  const seen = stores.get(server.dir);
  if (!seen || !isObject(value)) return value;
  const records = value.records;
  if (!isObject(records)) return value;
  return { ...value, records: Object.fromEntries(Object.entries(records).filter(([key, item]) => seen.get(`${name}\0${key}`) !== JSON.stringify(item))) };
};

export const readDataFile = (stores: StoreRecords, server: Server, name: string, ids?: SceneIds): Json | undefined => {
  if (extraQuietData.has(name)) return undefined;
  const file = path.join(server.dir, 'data', name);
  if (!existsSync(file)) return undefined;
  try {
    const text = readFileSync(file, 'utf8');
    const parsed = parse(text);
    return normalizeDataValue(name, withoutOldRecords(stores, server, name, parsed.value), server, ids);
  } catch {
    try { return normalizeStringExtra(readFileSync(file).toString('base64'), ids); } catch { return undefined; }
  }
};

export const changedData = (stores: StoreRecords, server: Server, before: Map<string, string>, after: Map<string, string>, ids?: SceneIds) => {
  const changed: Record<string, Json> = {};
  for (const [name, mark] of [...after].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (before.get(name) === mark || extraQuietData.has(name)) continue;
    const value = readDataFile(stores, server, name, ids);
    changed[normalizeStringExtra(name, ids)] = value === undefined ? '<removed>' : value;
  }
  for (const name of before.keys()) if (!after.has(name)) changed[normalizeStringExtra(name, ids)] = '<removed>';
  return changed;
};

export const touchedData = (stores: StoreRecords, server: Server, name: string, ids?: SceneIds): Json | undefined => {
  const data = path.join(server.dir, 'data');
  let names: string[];
  try { names = readdirSync(data); } catch { return undefined; }
  const original = names.find((item) => normalizeStringExtra(item) === name) ?? names.find((item) => normalizeStringExtra(item, ids) === name);
  return original === undefined ? undefined : readDataFile(stores, server, original, ids);
};
