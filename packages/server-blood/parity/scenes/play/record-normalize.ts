import { hostname } from 'node:os';
import { calm } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json } from '../types.ts';
import { randomNames } from '../random-names.ts';
import { isObject } from './json.ts';

const uuidPattern = /(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const integrateTempPattern = /oc-integrate-[A-Za-z0-9]{6}(?![A-Za-z0-9])/g;
const embeddedIsoPattern = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;

export const normalizeStringExtra = (text: string): string => {
  const head = text.startsWith('<!DOCTYPE html>') ? text.split('<br>')[0] ?? '' : text;
  return head.replace(uuidPattern, '<uuid>').replace(randomNames, '<random-name>')
    .replace(integrateTempPattern, 'oc-integrate-<tmp>')
    .replace(embeddedIsoPattern, (time) => Math.abs(Date.parse(time) - Date.now()) < 86_400_000 ? '<now iso>' : time);
};

export const normalizeJsonExtra = (value: Json): Json => {
  if (typeof value === 'string') return normalizeStringExtra(value);
  if (Array.isArray(value)) return value.map(normalizeJsonExtra);
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'expiresAt' && typeof item === 'number' ? '<later ms>' : key === 'host' && item === hostname() ? '<host>' : normalizeJsonExtra(item)]));
  }
  return value;
};

export const normalizeValue = (value: Json, server: Server): Json => normalizeJsonExtra(calm(value, server));

export const normalizeText = (text: string, server: Server): string => {
  const calmed = calm(text, server);
  if (typeof calmed !== 'string') throw new Error('record: calm returned non-text');
  return normalizeStringExtra(calmed);
};

export const normalizeDataValue = (name: string, value: Json, server: Server): Json => {
  const normalized = normalizeValue(value, server);
  if (name !== 'remote-clients.json' || !isObject(normalized)) return normalized;
  const clients = normalized.clients;
  if (!Array.isArray(clients)) return normalized;
  const mapped = clients.map((item) => {
    if (!isObject(item)) return item;
    const client = { ...item };
    if (typeof client.id === 'string' && /^[0-9a-f]{24}$/i.test(client.id)) client.id = '<client-id>';
    if (typeof client.tokenHash === 'string' && /^[0-9a-f]{64}$/i.test(client.tokenHash)) client.tokenHash = '<token-hash>';
    return client;
  });
  mapped.sort((a, b) => {
    if (!isObject(a)) return 0;
    if (!isObject(b)) return 0;
    const left = `${String(a.label ?? '')}\0${String(a.dedupeKey ?? '')}`;
    const right = `${String(b.label ?? '')}\0${String(b.dedupeKey ?? '')}`;
    return left.localeCompare(right);
  });
  return { ...normalized, clients: mapped };
};
