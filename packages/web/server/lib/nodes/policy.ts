export const HOST_ONLY_ROUTES = Object.freeze([
  '/api/auth',
  '/api/client-auth',
  '/api/config/settings',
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
  '/api/openchamber/nodes',
  '/api/openchamber/spaces',
]);

export const READ_ONLY_ROUTES = Object.freeze(['/api/provider', '/api/providers', '/api/projects']);

export const REFUSED_ACROSS_BOUNDARY_ROUTES = Object.freeze(['/api/fs/preview', '/api/fs/serve', '/api/preview/proxy']);

export const LOCAL_DESKTOP_ROUTES = Object.freeze(['/api/fs/reveal']);

const INTERNAL_NODE_ROUTES = [
  '/api/openchamber/node/workflow-agent',
  '/api/openchamber/node/outbox',
  '/api/openchamber/node/slots',
  '/api/openchamber/node/satellite',
  '/api/openchamber/node/projects/files',
  '/api/openchamber/node/session-move',
];

const READ_METHODS = new Set(['GET', 'HEAD']);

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

export const classifyNodeRoute = (method: string, pathname: string): NodeRouteRefusal | null => {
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
