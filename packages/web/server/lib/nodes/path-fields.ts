import type { JsonObject, JsonValue } from '../event-stream/contracts.js';
import { isJsonObject, isString } from '../event-stream/guards.js';
import { isSpaceKey, isUnderNodesRoot, parseNodeKey } from './paths.js';

export const ROUTING_QUERY_FIELDS = Object.freeze(['directory', 'location[directory]']);
export const QUERY_PATH_FIELDS = Object.freeze([...ROUTING_QUERY_FIELDS, 'sessionDirectory', 'path', 'cwd', 'root', 'file', 'worktree', 'target']);

export interface BodyPathRoute {
  method: string;
  pattern: RegExp;
  fields: readonly string[];
}
const SESSION_LOCATION_FIELDS = Object.freeze(['location.directory', 'directory']);
const WORKTREE_FIELDS = Object.freeze(['directory', 'path']);
const DIRECTORY_FIELD = Object.freeze(['directory']);
const PATH_FIELD = Object.freeze(['path']);
const FILE_LIST_FIELDS = Object.freeze(['path', 'paths']);
const INTEGRATE_FIELDS = Object.freeze(['directory', 'repoRoot', 'tempWorktreePath', 'plan.repoRoot', 'state.repoRoot', 'state.tempWorktreePath']);

const route = (method: string, pattern: RegExp, fields: readonly string[]): BodyPathRoute => ({ method, pattern, fields });

export const BODY_PATH_FIELDS: readonly BodyPathRoute[] = Object.freeze([
  route('POST', /^\/api\/session$/, SESSION_LOCATION_FIELDS),
  route('POST', /^\/api\/session-knowledge\/(?:pin|sync)$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/session\/[^/]+\/fork$/, SESSION_LOCATION_FIELDS),
  route('POST', /^\/api\/session\/[^/]+\/move$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/openchamber\/sessions\/[^/]+\/(?:send|fork|markdown-image-grants)$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/session\/[^/]+\/(?:prompt|command)$/, Object.freeze([])),
  route('POST', /^\/api\/terminal\/(?:create|force-kill|[^/]+\/restart)$/, Object.freeze(['cwd'])),
  route('POST', /^\/api\/message-queue\/sessions\/[^/]+\/items$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/fs\/write$/, PATH_FIELD),
  route('POST', /^\/api\/fs\/create$/, PATH_FIELD),
  route('POST', /^\/api\/fs\/mkdir$/, PATH_FIELD),
  route('POST', /^\/api\/fs\/delete$/, PATH_FIELD),
  route('POST', /^\/api\/fs\/rename$/, Object.freeze(['oldPath', 'newPath'])),
  route('POST', /^\/api\/fs\/clone$/, Object.freeze(['destinationPath'])),
  route('POST', /^\/api\/fs\/directory-stats$/, Object.freeze(['paths'])),
  route('POST', /^\/api\/fs\/exec$/, Object.freeze(['cwd'])),
  route('POST', /^\/api\/git\/(?:revert|apply-hunk)$/, PATH_FIELD),
  route('POST', /^\/api\/git\/(?:stage|unstage|diffs)$/, FILE_LIST_FIELDS),
  route('POST', /^\/api\/git\/commit$/, Object.freeze(['files', 'stageFiles'])),
  route('POST', /^\/api\/git\/worktrees(?:\/validate|\/preview)?$/, WORKTREE_FIELDS),
  route('DELETE', /^\/api\/git\/worktrees(?:\/checked)?$/, WORKTREE_FIELDS),
  route('POST', /^\/api\/git\/worktrees\/(?:teardown|archives)$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/git\/validate-directory$/, Object.freeze(['directory', 'worktreeRoot'])),
  route('POST', /^\/api\/git\/canonicalize-worktree-state$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/git\/(?:status\/batch|projects|project-worktrees)$/, Object.freeze(['directories'])),
  route('POST', /^\/api\/git\/integrate\/[a-z-]+$/, INTEGRATE_FIELDS),
  route('POST', /^\/api\/walkthrough\/(?:generate|cancel)$/, DIRECTORY_FIELD),
  route('POST', /^\/api\/source-control\/[a-z][a-z0-9-]{0,31}\/references\/across$/, Object.freeze(['contexts.*.directory'])),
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
  if (rest.length > 0) {
    if (Array.isArray(value)) {
      if (rest[0] !== '*') return true;
      return value.every((entry) => isJsonObject(entry) ? translateField(nodeId, entry, rest.slice(1)) : true);
    }
    return isJsonObject(value) ? translateField(nodeId, value, rest) : true;
  }
  if (Array.isArray(value)) {
    const translated: JsonValue[] = [];
    for (const entry of value) {
      const result = isString(entry) ? machinePathFor(nodeId, entry) : { ok: true as const, value: entry };
      if (!result.ok) return false;
      translated.push(result.value);
    }
    holder[head] = translated;
    return true;
  }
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
