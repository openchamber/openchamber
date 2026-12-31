import { binding } from '../../native.js';
import { areRemoteMachineFilesBlocked, ENTERPRISE_MODE_ERROR, isEnterpriseMode, isProviderConnectRequest,
  REMOTE_MACHINE_FILES_BLOCKED_ERROR, routeSegments } from '../enterprise-mode.js';
import { isProviderLogoWrite, matchesProviderAction } from '../appearance/provider-logo-id.js';
import { NODE_AGENT_ROUTE } from './agent-actions.js';
import { admittedSessionOf } from './push-rule.js';
import type { NodeRouteRefusal } from '../../../contracts/lib/nodes/policy.js';
export type { NodeRouteRefusal } from '../../../contracts/lib/nodes/policy.js';
export { squadArtifactRefusal } from '../../squad-artifact.js';

const api = (...paths: string[]) => Object.freeze(paths.map(path => `/api/${path}`));
export const HOST_ONLY_ROUTES = api('auth', 'client-auth', 'config/settings', 'environment', 'config/themes', 'themes',
  'push', 'notifications', 'guests', 'system', 'voice', 'tts', 'dictation', 'credential', 'integration',
  'openchamber/tunnel', 'openchamber/secret', 'openchamber/nodes', 'openchamber/spaces');
export const READ_ONLY_ROUTES = api('provider', 'providers', 'projects');
export const REFUSED_ACROSS_BOUNDARY_ROUTES = api('fs/preview', 'fs/serve', 'preview/proxy');
export const LOCAL_DESKTOP_ROUTES = api('fs/reveal');
export const INTERNAL_NODE_REFUSAL: NodeRouteRefusal = {
  status: 403, code: 'hub_internal_only', message: 'Only the hub itself can send this request to a machine.',
};
const rules = {
  filesBlocked: areRemoteMachineFilesBlocked, enterprise: isEnterpriseMode,
  files: REMOTE_MACHINE_FILES_BLOCKED_ERROR, managed: ENTERPRISE_MODE_ERROR,
  internal: [NODE_AGENT_ROUTE, ...['workflow-agent', 'outbox', 'slots', 'icon', 'satellite', 'projects/files', 'session-move', 'secret']
    .map(name => `/api/openchamber/node/${name}`)],
  internalRefusal: INTERNAL_NODE_REFUSAL, host: HOST_ONLY_ROUTES, desktop: LOCAL_DESKTOP_ROUTES,
  refused: REFUSED_ACROSS_BOUNDARY_ROUTES, readOnly: READ_ONLY_ROUTES,
};
const authorize = binding<(path: string, kind: string, policy: typeof rules) => NodeRouteRefusal | null>('spaces.routePolicy');
const read = (method: string) => method === 'GET' || method === 'HEAD';
const segments = (path: string) => routeSegments(path)?.join('/') ?? '';
export function machineUpdatePath(method: string, path: string) {
  if (method.toUpperCase() === 'GET' && path === '/api/openchamber/node/update-check') return '/api/openchamber/update-check';
  if (method.toUpperCase() === 'POST' && path === '/api/openchamber/node/update-install') return '/api/openchamber/update-install';
  return null;
}
const renew = (method: string, path: string) => method === 'POST' && /^\/api\/provider\/accounts\/[\w-]+\/renew$/.test(path);
const oauth = /^\/api\/integration\/[\w.-]+\/connect\/oauth\/[\w-]+$/;
const credential = /^\/api\/credential\/[\w-]+$/;
export function isMachineSignInRoute(method: string, path: string) {
  switch (method) {
    case 'GET': return /^\/api\/integration(?:\/[\w.-]+)?$/.test(path) || oauth.test(path);
    case 'DELETE': return oauth.test(path) || credential.test(path);
    case 'PATCH': return credential.test(path);
    case 'POST': return renew(method, path) || /^\/api\/credential\/[\w-]+\/activate$/.test(path)
      || /^\/api\/integration\/[\w.-]+\/connect\/(?:key|external|oauth(?:\/[\w-]+\/(?:complete|callback))?)$/.test(path);
    default: return false;
  }
}
export const isProviderToggle = (method: string, path: string) =>
  method === 'PUT' && /^api\/provider\/[^/]+\/disabled$/i.test(segments(path));
export const marksHubRoute = (method: string, path: string) => admittedSessionOf(method, path) !== null ||
  isMachineSignInRoute(method, path) || isProviderToggle(method, path) || /^\/api\/(?:browser-control|openchamber\/secret)\//i.test(path) ||
  /^\/api\/(?:routing|environment|config\/plugins)(?:\/|$)/i.test(path) ||
  /^\/api\/quota\/(?:credentials|[^/]+\/(?:gift-reset|limit-resets?))(?:\/|$)/i.test(path) ||
  /^\/api\/(?:provider\/[^/]+\/source|config(?:\/mcp(?:\/[^/]+)?)?)\/?$/i.test(path);
export const isClassifierWrite = (method: string, path: string) =>
  !read(method) && /^api\/(?:config\/machine-classification|routing)\/(?:token|classifier)(?:\/|$)/i.test(segments(path));
export const isMachineProviderSetup = (method: string, path: string) =>
  method === 'POST' && /^\/api\/provider\/(?:discover-models|create|edit-connection)\/machine$/.test(path);
export const isQuotaRoute = (path: string) => /^api\/quota(?:\/|$)/i.test(segments(path)) || /^\/api\/quota/i.test(path);
const quota = (suffix: string) => new RegExp(`^/api/quota/(?!credentials(?:/|$))[a-z0-9][a-z0-9.-]{0,63}${suffix}$`, 'i');
const gift = quota('/gift-reset/use');
const resets = quota('/limit-resets');
const reset = quota('/limit-reset/use');
const usage = quota('');
export const isQuotaGiftReset = (method: string, path: string) => method.toUpperCase() === 'POST' && gift.test(path);
export const isQuotaLimitReset = (method: string, path: string) =>
  method.toUpperCase() === 'GET' ? resets.test(path) : method.toUpperCase() === 'POST' && reset.test(path);
export const isPluginContentWrite = (method: string, path: string) =>
  /^(POST|PATCH|PUT)$/i.test(method) && /^\/api\/config\/plugins\/(file|entry)(\/|$)/i.test(path)
  && !(method === 'PUT' && /^\/api\/config\/plugins\/(file|entry)\/[^/]+\/enabled\/?$/i.test(path));

export function machineReadPath(method: string, path: string) {
  if (!read(method)) return path;
  const parts = routeSegments(path);
  if (!parts) return null;
  const key = parts.join('/');
  if (/^api\/(model(\/default)?|provider(\/[^/]+)?)$/i.test(key) && key.toLowerCase() !== 'api/provider/disabled') {
    return `/api/openchamber/settings/catalog/${parts.slice(1).map(encodeURIComponent).join('/')}`;
  }
  if (/^api\/config$/i.test(key)) return '/api/openchamber/settings/config-view';
  const plugin = /^api\/config\/plugins(?:\/(entry|file)\/([^/]+))?$/i.exec(key);
  if (plugin) return '/api/config/machine-plugins' + (plugin[1] && plugin[2] ? `/${plugin[1].toLowerCase()}/${encodeURIComponent(plugin[2])}` : '');
  const mcp = /^api\/config\/mcp(?:\/([^/]+))?$/i.exec(key);
  if (mcp) return '/api/config/machine-mcp' + (mcp[1] ? `/${encodeURIComponent(mcp[1])}` : '');
  const source = /^api\/provider\/([^/]+)\/source$/i.exec(key)?.[1];
  return source ? `/api/provider/${encodeURIComponent(source)}/source/machine` : path;
}
function family(method: string, path: string) {
  const key = segments(path);
  if (/^api\/browser-control\/(?:uploads\/|capture-result$)/i.test(key)) return 'files';
  if (/^api\/routing(?:\/|$)/i.test(key)) return 'routing';
  if (machineUpdatePath(method, path)) return 'managed';
  if (/^\/api\/openchamber\/(?:node\/)?update-(check|install)(\/|$)/i.test(path)) return 'update';
  if (isQuotaRoute(path)) {
    if (isQuotaGiftReset(method, path) || isQuotaLimitReset(method, path)) return 'managed';
    return method.toUpperCase() === 'GET' && usage.test(path) ? 'allow' : 'quota';
  }
  if (isProviderLogoWrite(method, path)) return 'allow';
  if (isProviderToggle(method, path) || isClassifierWrite(method, path) || isMachineProviderSetup(method, path)
    || (method === 'POST' && path === '/api/provider/edit/machine') || (method === 'DELETE' && matchesProviderAction(path, 'auth'))
    || (method === 'GET' && matchesProviderAction(path, 'removal-check'))) return 'managed';
  if (isMachineSignInRoute(method, path)) return isProviderConnectRequest(method, path) || renew(method, path) ? 'managed' : 'allow';
  return read(method.toUpperCase()) ? 'read' : 'write';
}
export const classifyNodeRoute = (method: string, path: string) => authorize(path.toLowerCase(), family(method, path), rules);
