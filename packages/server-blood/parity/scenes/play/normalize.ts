import { readFileSync } from 'node:fs';
import path from 'node:path';
import { calm, parse, quietHeaders } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json } from '../types.ts';
import { orElse } from './attempt.ts';
import { isObject, parseJson, type JsonObject } from './json.ts';
import { randomNames } from '../random-names.ts';

const uuidPattern = /[0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12}/gi;
const rangeRevisionPattern = /^([0-9a-f]{7,64}):(\d+):\d+:\d+:(\d+):\d+$/;
const integrateTempPattern = /oc-integrate-[A-Za-z0-9]{6}(?![A-Za-z0-9])/g;
const embeddedIsoPattern = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g;
const calmIso = (token: string) => {
  const time = Date.parse(token);
  return Number.isFinite(time) && Math.abs(time - Date.now()) < 86_400_000 ? '<now iso>' : token;
};

const OPAQUE_ID_FIELDS = new Set([
  'repositoryId', 'worktreeId', 'fingerprint', 'configRevision', 'endpointFingerprint', 'targetFingerprints',
  'expectedFingerprint', 'credentialId', 'candidateId', 'ino',
]);
export type SceneIds = Map<string, string> & { secret?: string };
const loopbackPortPattern = /((?:127\.0\.0\.1|localhost|\[::1\])):\d+/g;
const repoTokenPattern = /\brepo_[A-Za-z0-9_-]{43}\b/g;

export const makeSceneIds = (server: Server): SceneIds => {
  const ids: SceneIds = new Map();
  const endpoint = orElse(() => parseJson(readFileSync(path.join(server.dir, 'data', 'git-credential-endpoint.json'), 'utf8')), null);
  if (isObject(endpoint) && typeof endpoint.secret === 'string' && endpoint.secret) ids.secret = endpoint.secret;
  return ids;
};

const opaqueLabel = (ids: SceneIds, raw: string): string => {
  const key = raw.toLowerCase();
  let label = ids.get(key);
  if (!label) {
    label = `<id ${ids.size + 1}>`;
    ids.set(key, label);
  }
  return label;
};

export const normalizeStringExtra = (text: string, ids?: SceneIds, field?: string): string => {
  if (ids && field && OPAQUE_ID_FIELDS.has(field) && text) return opaqueLabel(ids, text);
  let value = text;
  if (ids?.secret) value = value.split(ids.secret).join('<secret>');
  value = value.replace(rangeRevisionPattern, '$1:$2:<time>:$3:<inode>');
  value = value.replace(/ocgit:v2:https:[A-Za-z0-9:_-]+|identity-\d{13}-[a-z0-9]+/g, (token) => (ids ? opaqueLabel(ids, token) : '<login>'));
  value = value.replace(repoTokenPattern, (token) => (ids ? opaqueLabel(ids, token) : '<repo>'));
  value = value.replace(uuidPattern, (token) => (ids ? opaqueLabel(ids, token) : '<uuid>'));
  value = value.replace(randomNames, '<random-name>');
  value = value.replace(integrateTempPattern, 'oc-integrate-<tmp>');
  value = value.replace(embeddedIsoPattern, calmIso);
  value = value.replace(/<br> &nbsp; &nbsp;at [^<]*(?=<br>|<\/pre>)/g, '');
  return ids ? value.replace(loopbackPortPattern, '$1:<port>') : value;
};

export const normalizeJsonExtra = (value: Json, ids?: SceneIds, field?: string): Json => {
  if (typeof value === 'string') return normalizeStringExtra(value, ids, field);
  if (typeof value === 'number') {
    if (ids && field && OPAQUE_ID_FIELDS.has(field)) return opaqueLabel(ids, String(value));
    if (field && /At$/.test(field) && Math.abs(value - Date.now()) < 400 * 86_400_000) return '<now ms>';
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => normalizeJsonExtra(item, ids, field));
  if (isObject(value)) {
    const out: JsonObject = {};
    const archive = typeof value.ref === 'string' && value.ref.startsWith('refs/openchamber/archive/');
    for (const [key, item] of Object.entries(value)) {
      if (archive && key === 'commit') { out[key] = '<archive commit>'; continue; }
      const normalizedKey = normalizeStringExtra(key, ids);
      out[normalizedKey] = normalizeJsonExtra(item, ids, key);
    }
    return out;
  }
  return value;
};

export const normalizeValue = (value: Json, server: Server, ids?: SceneIds): Json => normalizeJsonExtra(calm(value, server), ids);

export const normalizeDataValue = (name: string, value: Json, server: Server, ids?: SceneIds): Json => {
  const normalized = normalizeValue(value, server, ids);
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

export const normalizeText = (text: string, server: Server, ids?: SceneIds): string => {
  const calmed = calm(text, server);
  if (typeof calmed !== 'string') throw new Error('calm returned non-text for text input');
  return normalizeStringExtra(calmed, ids);
};

export const normalizeHeaders = (headers: Headers, server: Server, ids?: SceneIds) => {
  const out: Record<string, string> = {};
  for (const [name, value] of headers) {
    if (name.toLowerCase() in quietHeaders) continue;
    out[name.toLowerCase()] = name.toLowerCase() === 'etag' ? '<etag>' : normalizeText(value, server, ids);
  }
  return out;
};

export type ParsedBody = { value: Json; text: boolean; raw: Json };

export const parseBody = (text: string, server: Server, ids?: SceneIds): ParsedBody => {
  const parsed = parse(text);
  const raw = parsed.value;
  return { value: normalizeValue(parsed.value, server, ids), text: parsed.text, raw };
};
