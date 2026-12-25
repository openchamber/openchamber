import { areRemoteMachineFilesBlocked, REMOTE_MACHINE_FILES_BLOCKED_ERROR, ENTERPRISE_MODE_ERROR, isEnterpriseMode, isProviderConnectRequest, routeSegments } from '../enterprise-mode.js';
import { isRecord } from '../shared/object-guards.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { isProviderLogoWrite, matchesProviderAction } from '../appearance/provider-logo-id.js';
import { NODE_AGENT_ROUTE } from './agent-actions.js';
import { admittedSessionOf } from './push-rule.js';

export const HOST_ONLY_ROUTES = Object.freeze([
  '/api/auth',
  '/api/client-auth',
  '/api/config/settings',
  '/api/environment',
  '/api/config/themes',
  '/api/themes',
  '/api/push',
  '/api/notifications',
  '/api/guests',
  '/api/system',
  '/api/voice',
  '/api/tts',
  '/api/dictation',
  '/api/credential',
  '/api/integration',
  '/api/openchamber/tunnel',
  '/api/openchamber/secret',
  '/api/openchamber/nodes',
  '/api/openchamber/spaces',
]);

export const READ_ONLY_ROUTES = Object.freeze(['/api/provider', '/api/providers', '/api/projects']);

export const REFUSED_ACROSS_BOUNDARY_ROUTES = Object.freeze(['/api/fs/preview', '/api/fs/serve', '/api/preview/proxy']);

export const LOCAL_DESKTOP_ROUTES = Object.freeze(['/api/fs/reveal']);

const INTERNAL_NODE_ROUTES = [
  NODE_AGENT_ROUTE,
  '/api/openchamber/node/workflow-agent',
  '/api/openchamber/node/outbox',
  '/api/openchamber/node/slots',
  '/api/openchamber/node/icon',
  '/api/openchamber/node/satellite',
  '/api/openchamber/node/projects/files',
  '/api/openchamber/node/session-move',
  '/api/openchamber/node/secret',
];

const READ_METHODS = new Set(['GET', 'HEAD']);

const MACHINE_UPDATE_ROUTES: ReadonlyMap<string, string> = new Map([
  ['GET /api/openchamber/node/update-check', '/api/openchamber/update-check'],
  ['POST /api/openchamber/node/update-install', '/api/openchamber/update-install'],
]);

const MACHINE_UPDATE_FAMILY = /^\/api\/openchamber\/(?:node\/)?update-(?:check|install)(?:\/|$)/i;

export const machineUpdatePath = (method: string, pathname: string) => MACHINE_UPDATE_ROUTES.get(`${method.toUpperCase()} ${pathname}`) ?? null;

const SIGN_IN_ROUTES: ReadonlyArray<readonly [string, RegExp]> = [
  ['GET', /^\/api\/integration(?:\/[\w.-]+)?$/],
  ['POST', /^\/api\/integration\/[\w.-]+\/connect\/(?:key|external|oauth)$/],
  ['GET', /^\/api\/integration\/[\w.-]+\/connect\/oauth\/[\w-]+$/],
  ['DELETE', /^\/api\/integration\/[\w.-]+\/connect\/oauth\/[\w-]+$/],
  ['POST', /^\/api\/integration\/[\w.-]+\/connect\/oauth\/[\w-]+\/(?:complete|callback)$/],
  ['PATCH', /^\/api\/credential\/[\w-]+$/],
  ['DELETE', /^\/api\/credential\/[\w-]+$/],
  ['POST', /^\/api\/credential\/[\w-]+\/activate$/],
];

const isAccountRenewal = (method: string, pathname: string) =>
  method === 'POST' && /^\/api\/provider\/accounts\/[\w-]+\/renew$/.test(pathname);

export const isMachineSignInRoute = (method: string, pathname: string) =>
  isAccountRenewal(method, pathname) || SIGN_IN_ROUTES.some(([verb, path]) => method === verb && path.test(pathname));

export const isProviderToggle = (method: string, pathname: string) =>
  method === 'PUT' && /^api\/provider\/[^/]+\/disabled$/i.test(routeSegments(pathname)?.join('/') ?? '');

export const marksHubRoute = (method: string, pathname: string) => admittedSessionOf(method, pathname) !== null || isMachineSignInRoute(method, pathname) || isProviderToggle(method, pathname)
  || /^\/api\/(?:browser-control\/|openchamber\/secret\/)/i.test(pathname)
  || /^\/api\/(?:routing|environment)(?:\/|$)/i.test(pathname)
  || /^\/api\/quota\/(?:credentials(?:\/|$)|[^/]+\/(?:gift-reset|limit-resets?)(?:\/|$))/i.test(pathname)
  || /^\/api\/config\/plugins(?:\/|$)/i.test(pathname)
  || /^\/api\/(?:provider\/[^/]+\/source|config(?:\/mcp(?:\/[^/]+)?)?)\/?$/i.test(pathname);

export const isClassifierWrite = (method: string, pathname: string) =>
  !READ_METHODS.has(method) && /^api\/(?:config\/machine-classification|routing)\/(?:token|classifier)(?:\/|$)/i.test(routeSegments(pathname)?.join('/') ?? '');

export const isMachineProviderSetup = (method: string, pathname: string) =>
  method === 'POST' && (pathname === '/api/provider/discover-models/machine' || pathname === '/api/provider/create/machine' || pathname === '/api/provider/edit-connection/machine');

const QUOTA_FAMILY = /^api\/quota(?:\/|$)/i;
const QUOTA_READ = /^\/api\/quota\/(?!credentials$)[a-z0-9][a-z0-9.-]{0,63}$/i;
const QUOTA_GIFT_RESET = /^\/api\/quota\/(?!credentials\/)[a-z0-9][a-z0-9.-]{0,63}\/gift-reset\/use$/i;
const QUOTA_LIMIT_RESETS = /^\/api\/quota\/(?!credentials\/)[a-z0-9][a-z0-9.-]{0,63}\/limit-resets$/i;
const QUOTA_LIMIT_RESET_USE = /^\/api\/quota\/(?!credentials\/)[a-z0-9][a-z0-9.-]{0,63}\/limit-reset\/use$/i;

export const isQuotaRoute = (pathname: string) =>
  QUOTA_FAMILY.test(routeSegments(pathname)?.join('/') ?? '') || pathname.toLowerCase().startsWith('/api/quota');

export const isQuotaGiftReset = (method: string, pathname: string) => method.toUpperCase() === 'POST' && QUOTA_GIFT_RESET.test(pathname);

export const isQuotaLimitReset = (method: string, pathname: string) =>
  (method.toUpperCase() === 'GET' && QUOTA_LIMIT_RESETS.test(pathname)) || (method.toUpperCase() === 'POST' && QUOTA_LIMIT_RESET_USE.test(pathname));

const isMachineQuotaRead = (method: string, pathname: string) => method.toUpperCase() === 'GET' && QUOTA_READ.test(pathname);

export const isPluginContentWrite = (method: string, pathname: string) =>
  /^(?:POST|PATCH|PUT)$/i.test(method) && /^\/api\/config\/plugins\/(?:file|entry)(?:\/|$)/i.test(pathname)
  && !(method === 'PUT' && /^\/api\/config\/plugins\/(?:file|entry)\/[^/]+\/enabled\/?$/i.test(pathname));

export interface NodeRouteRefusal {
  status: number;
  code: string;
  message: string;
}

export const INTERNAL_NODE_REFUSAL: NodeRouteRefusal = {
  status: 403,
  code: 'hub_internal_only',
  message: 'Only the hub itself can send this request to a machine.',
};

const matchesRoute = (pathname: string, route: string) => pathname === route || pathname.startsWith(`${route}/`);

export function machineReadPath(method: string, pathname: string) {
  if (!READ_METHODS.has(method)) return pathname;
  const segments = routeSegments(pathname);
  if (!segments) return null;
  const canonical = `/${segments.join('/')}`;
  if (/^\/api\/(?:model(?:\/default)?|provider(?:\/[^/]+)?)$/i.test(canonical) && canonical.toLowerCase() !== '/api/provider/disabled') {
    return `/api/openchamber/settings/catalog/${segments.slice(1).map(encodeURIComponent).join('/')}`;
  }
  const plugin = /^\/api\/config\/plugins(?:\/(entry|file)\/([^/]+))?$/i.exec(canonical);
  if (plugin) return `/api/config/machine-plugins${plugin[1] && plugin[2] ? `/${plugin[1].toLowerCase()}/${encodeURIComponent(plugin[2])}` : ''}`;
  if (/^\/api\/config$/i.test(canonical)) return '/api/openchamber/settings/config-view';
  const mcp = /^\/api\/config\/mcp(?:\/([^/]+))?$/i.exec(canonical);
  if (mcp) return `/api/config/machine-mcp${mcp[1] ? `/${encodeURIComponent(mcp[1])}` : ''}`;
  const source = /^\/api\/provider\/([^/]+)\/source$/i.exec(canonical);
  if (source?.[1]) return `/api/provider/${encodeURIComponent(source[1])}/source/machine`;
  return pathname;
}

export function squadArtifactRefusal(action: JsonValue | undefined, input: JsonValue | ControlInput | undefined): NodeRouteRefusal | null {
  if (action !== 'lead.poolDetails' || !isRecord(input) || !('artifactId' in input) || !areRemoteMachineFilesBlocked()) return null;
  return { status: 403, code: 'enterprise_mode', message: 'The administrator turned off sharing squad attachments between machines.' };
}

export const classifyNodeRoute = (method: string, pathname: string): NodeRouteRefusal | null => {
  if (/^api\/browser-control\/(?:uploads\/|capture-result$)/i.test(routeSegments(pathname)?.join('/') ?? '') && areRemoteMachineFilesBlocked()) {
    return { status: 403, code: 'enterprise_mode', message: REMOTE_MACHINE_FILES_BLOCKED_ERROR };
  }
  if (/^api\/routing(?:\/|$)/i.test(routeSegments(pathname)?.join('/') ?? '')) {
    return { status: 403, code: 'host_only_route', message: 'Use machine classification settings for a paired machine.' };
  }
  if (machineUpdatePath(method, pathname)) {
    return isEnterpriseMode() ? { status: 403, code: 'enterprise_mode', message: ENTERPRISE_MODE_ERROR } : null;
  }
  if (MACHINE_UPDATE_FAMILY.test(pathname)) {
    return { status: 403, code: 'host_only_route', message: 'Check for and start a machine\'s update with GET node/update-check and POST node/update-install.' };
  }
  if (isQuotaRoute(pathname)) {
    if (isQuotaGiftReset(method, pathname) || isQuotaLimitReset(method, pathname)) return isEnterpriseMode() ? { status: 403, code: 'enterprise_mode', message: ENTERPRISE_MODE_ERROR } : null;
    if (isMachineQuotaRead(method, pathname)) return null;
    return { status: 403, code: 'host_only_route', message: 'Set up usage credentials in OpenChamber on that machine itself.' };
  }
  if (isProviderLogoWrite(method, pathname)) return null;
  if (isProviderToggle(method, pathname) || isClassifierWrite(method, pathname) || isMachineProviderSetup(method, pathname) || (method === 'POST' && pathname === '/api/provider/edit/machine')
    || (method === 'DELETE' && matchesProviderAction(pathname, 'auth')) || (method === 'GET' && matchesProviderAction(pathname, 'removal-check'))) {
    return isEnterpriseMode() ? { status: 403, code: 'enterprise_mode', message: ENTERPRISE_MODE_ERROR } : null;
  }
  if (isMachineSignInRoute(method, pathname)) {
    return isEnterpriseMode() && (isProviderConnectRequest(method, pathname) || isAccountRenewal(method, pathname))
      ? { status: 403, code: 'enterprise_mode', message: ENTERPRISE_MODE_ERROR }
      : null;
  }
  const lower = pathname.toLowerCase();
  if (INTERNAL_NODE_ROUTES.some((route) => matchesRoute(lower, route))) return INTERNAL_NODE_REFUSAL;
  if (HOST_ONLY_ROUTES.some((route) => matchesRoute(lower, route))) {
    return { status: 403, code: 'host_only_route', message: 'This route exists on the hub only and is not forwarded to a machine.' };
  }
  if (LOCAL_DESKTOP_ROUTES.some((route) => matchesRoute(lower, route))) {
    return { status: 403, code: 'refused_across_boundary', message: 'This opens a window on the computer the server runs on, so it is not sent to another machine.' };
  }
  if (REFUSED_ACROSS_BOUNDARY_ROUTES.some((route) => matchesRoute(lower, route))) {
    return { status: 403, code: 'refused_across_boundary', message: 'A file of another machine is not served as a page here; open it in that machine\'s own window.' };
  }
  if (READ_ONLY_ROUTES.some((route) => matchesRoute(lower, route)) && !READ_METHODS.has(method.toUpperCase())) {
    return { status: 403, code: 'node_read_only_route', message: 'Change this on the machine itself, in its own window.' };
  }
  return null;
};

