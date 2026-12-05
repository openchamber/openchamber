import type { JsonObject, JsonValue } from '../event-stream/contracts.js';
import { isJsonObject, isString } from '../event-stream/guards.js';
import { isSpaceKey, isUnderNodesRoot, parseNodeKey } from './paths.js';

export const ROUTING_QUERY_FIELDS = Object.freeze(['directory', 'location[directory]']);
export const QUERY_PATH_FIELDS = Object.freeze([...ROUTING_QUERY_FIELDS, 'path', 'cwd', 'root', 'file', 'worktree', 'target']);

export interface BodyPathRoute {
  method: string;
  pattern: RegExp;
  fields: readonly string[];
}

const SESSION_LOCATION_FIELDS = Object.freeze(['location.directory', 'directory']);
const WORKTREE_FIELDS = Object.freeze(['directory', 'path']);

export const BODY_PATH_FIELDS: readonly BodyPathRoute[] = Object.freeze([
  { method: 'POST', pattern: /^\/api\/session$/, fields: SESSION_LOCATION_FIELDS },
  { method: 'POST', pattern: /^\/api\/session\/[^/]+\/fork$/, fields: SESSION_LOCATION_FIELDS },
  { method: 'POST', pattern: /^\/api\/session\/[^/]+\/move$/, fields: Object.freeze(['directory']) },
  { method: 'POST', pattern: /^\/api\/terminal\/create$/, fields: Object.freeze(['cwd']) },
  { method: 'POST', pattern: /^\/api\/git\/worktrees$/, fields: WORKTREE_FIELDS },
  { method: 'DELETE', pattern: /^\/api\/git\/worktrees$/, fields: WORKTREE_FIELDS },
]);

export const bodyRouteOf = (method: string, pathname: string) => BODY_PATH_FIELDS
  .find((route) => route.method === method.toUpperCase() && route.pattern.test(pathname)) ?? null;

export type PathTranslation = { ok: true; value: string } | { ok: false };

export const machinePathFor = (nodeId: string, value: string): PathTranslation => {
  const parsed = parseNodeKey(value);
  if (parsed) return parsed.nodeId === nodeId ? { ok: true, value: parsed.path } : { ok: false };
  if (isUnderNodesRoot(value) || isSpaceKey(value)) return { ok: false };
  return { ok: true, value };
};

export const translateQuery = (nodeId: string, params: URLSearchParams) => {
  for (const field of QUERY_PATH_FIELDS) {
    const values = params.getAll(field);
    if (values.length === 0) continue;
    const translated: string[] = [];
    for (const value of values) {
      const result = machinePathFor(nodeId, value);
      if (!result.ok) return false;
      translated.push(result.value);
    }
    params.delete(field);
    for (const value of translated) params.append(field, value);
  }
  return true;
};

const translateField = (nodeId: string, holder: JsonObject, segments: string[]): boolean => {
  const [head, ...rest] = segments;
  if (head === undefined || !(head in holder)) return true;
  const value = holder[head];
  if (rest.length > 0) return isJsonObject(value) ? translateField(nodeId, value, rest) : true;
  if (!isString(value)) return true;
  const result = machinePathFor(nodeId, value);
  if (!result.ok) return false;
  holder[head] = result.value;
  return true;
};

const copyJson = (value: JsonValue): JsonValue => JSON.parse(JSON.stringify(value));

export const translateBody = (nodeId: string, route: BodyPathRoute, body: JsonValue): { ok: true; body: JsonValue } | { ok: false } => {
  if (!isJsonObject(body)) return { ok: true, body };
  const copy = copyJson(body);
  if (!isJsonObject(copy)) return { ok: true, body };
  for (const field of route.fields) {
    if (!translateField(nodeId, copy, field.split('.'))) return { ok: false };
  }
  return { ok: true, body: copy };
};
