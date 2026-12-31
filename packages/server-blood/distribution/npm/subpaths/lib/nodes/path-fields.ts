import { binding } from '../../native.js';
import type * as Fields from '../../../contracts/lib/nodes/path-fields.js';

export const ROUTING_QUERY_FIELDS = Object.freeze(['directory', 'location[directory]']);
export const QUERY_PATH_FIELDS = Object.freeze([
  ...ROUTING_QUERY_FIELDS, 'sessionDirectory', 'path', 'cwd', 'root', 'file', 'worktree', 'target',
]);
const session = Object.freeze(['location.directory', 'directory']);
const worktree = Object.freeze(['directory', 'path']);
const directory = Object.freeze(['directory']);
const path = Object.freeze(['path']);
const files = Object.freeze(['path', 'paths']);
const integrate = Object.freeze(['directory', 'repoRoot', 'tempWorktreePath', 'plan.repoRoot', 'state.repoRoot', 'state.tempWorktreePath']);
const post = (pattern: RegExp, fields: readonly string[]) => ({ method: 'POST', pattern, fields: Object.freeze(fields) });

export const BODY_PATH_FIELDS: readonly Fields.BodyPathRoute[] = Object.freeze([
  post(/^\/api\/session$/, session),
  post(/^\/api\/session-knowledge\/(?:pin|sync)$/, directory),
  post(/^\/api\/session\/[^/]+\/fork$/, session),
  post(/^\/api\/session\/[^/]+\/move$/, directory),
  post(/^\/api\/openchamber\/sessions\/[^/]+\/(?:send|fork|markdown-image-grants)$/, directory),
  post(/^\/api\/session\/[^/]+\/(?:prompt|command)$/, []),
  post(/^\/api\/terminal\/(?:create|force-kill|[^/]+\/restart)$/, ['cwd']),
  post(/^\/api\/message-queue\/sessions\/[^/]+\/items$/, directory),
  post(/^\/api\/fs\/write$/, path),
  post(/^\/api\/fs\/create$/, path),
  post(/^\/api\/fs\/mkdir$/, path),
  post(/^\/api\/fs\/delete$/, path),
  post(/^\/api\/fs\/rename$/, ['oldPath', 'newPath']),
  post(/^\/api\/fs\/clone$/, ['destinationPath']),
  post(/^\/api\/fs\/directory-stats$/, ['paths']),
  post(/^\/api\/fs\/exec$/, ['cwd']),
  post(/^\/api\/git\/(?:revert|apply-hunk)$/, path),
  post(/^\/api\/git\/(?:stage|unstage|diffs)$/, files),
  post(/^\/api\/git\/commit$/, ['files', 'stageFiles']),
  post(/^\/api\/git\/worktrees(?:\/validate|\/preview)?$/, worktree),
  { method: 'DELETE', pattern: /^\/api\/git\/worktrees(?:\/checked)?$/, fields: worktree },
  post(/^\/api\/git\/worktrees\/(?:teardown|archives)$/, directory),
  post(/^\/api\/git\/validate-directory$/, ['directory', 'worktreeRoot']),
  post(/^\/api\/git\/canonicalize-worktree-state$/, directory),
  post(/^\/api\/git\/(?:status\/batch|projects|project-worktrees)$/, ['directories']),
  post(/^\/api\/git\/integrate\/[a-z-]+$/, integrate),
  post(/^\/api\/walkthrough\/(?:generate|cancel)$/, directory),
]);

export const bodyRouteOf: typeof Fields.bodyRouteOf = (method, pathname) =>
  BODY_PATH_FIELDS.find(route => route.method === method.toUpperCase() && route.pattern.test(pathname)) ?? null;
export const machinePathFor = binding<typeof Fields.machinePathFor>('spaces.machinePath');
export const translateBody = binding<typeof Fields.translateBody>('spaces.bodyPaths');
const query = binding<(node: string, params: URLSearchParams, fields: readonly string[]) => boolean>('spaces.queryPaths');
export const translateQuery: typeof Fields.translateQuery = (node, params) => query(node, params, QUERY_PATH_FIELDS);
