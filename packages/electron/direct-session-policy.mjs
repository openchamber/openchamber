import { z } from 'zod';

const hostSchema = z.object({
  id: z.string().optional(),
  url: z.string().optional(),
  apiUrl: z.string().optional(),
  serverId: z.string().optional(),
  relay: z.object({ serverId: z.string().optional() }).nullish(),
});

const stringValue = (raw) => z.string().safeParse(raw).data ?? '';

const readHost = (host) => hostSchema.safeParse(host).data ?? {};

const headerEntriesSchema = z.union([
  z.array(z.tuple([z.coerce.string(), z.coerce.string()])),
  z.instanceof(Headers).transform((headers) => [...headers.entries()]),
  z.record(z.string(), z.coerce.string()).transform((headers) => Object.entries(headers)),
]);

const headerEntries = (headers) => headerEntriesSchema.safeParse(headers).data ?? [];

const DROPPED_REQUEST_HEADERS = new Set([
  'connection',
  'content-length',
  'cookie',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const DROPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-connection',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const pathPrefix = (pathname) => String(pathname || '').replace(/\/+$/, '');

const pathWithin = (pathname, prefix) => (
  prefix === '' || pathname === prefix || pathname.startsWith(`${prefix}/`)
);

const socketSchemeAsHttp = (url) => {
  if (url.protocol === 'wss:') url.protocol = 'https:';
  else if (url.protocol === 'ws:') url.protocol = 'http:';
  return url;
};

export const normalizeDirectSessionUrl = (raw) => {
  const trimmed = stringValue(raw).trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
};

export const directSessionHostUrl = (host) => {
  const parsed = readHost(host);
  const raw = parsed.apiUrl?.trim() ? parsed.apiUrl : parsed.url;
  return normalizeDirectSessionUrl(raw);
};

export const expectedDirectSessionServerId = (host) => {
  const parsed = readHost(host);
  const direct = (parsed.serverId ?? '').trim();
  if (direct) return direct;
  return (parsed.relay?.serverId ?? '').trim();
};

export const directSessionHostId = (host) => (readHost(host).id ?? '').trim();

export const directSessionOptIn = (host, optInHostIds) => {
  const hostId = directSessionHostId(host);
  if (!hostId || readHost(host).relay) return false;
  if (!Array.isArray(optInHostIds) || !optInHostIds.includes(hostId)) return false;
  if (!directSessionHostUrl(host)) return false;
  return expectedDirectSessionServerId(host) !== '';
};

export const directSessionCanSignIn = (host) => {
  if (!directSessionHostId(host) || readHost(host).relay) return false;
  return directSessionHostUrl(host) !== null;
};

export const directSessionOptInHostIds = (value) => {
  const parsed = z.array(z.unknown()).safeParse(value);
  if (!parsed.success) return [];
  const ids = new Set();
  for (const entry of parsed.data) {
    const id = (z.string().safeParse(entry).data ?? '').trim();
    if (id) ids.add(id);
  }
  return [...ids];
};

export const directSessionPartition = (hostId) => {
  const id = directSessionHostId({ id: hostId });
  if (!id) throw new Error('direct session partition needs a saved host id');
  return `persist:openchamber-direct-${id.replace(/[^A-Za-z0-9._-]/g, '-')}`;
};

export const directSessionLoginUrl = (host) => directSessionHostUrl(host)?.toString() ?? null;

export const buildDirectSessionHealthUrl = (host) => {
  const base = directSessionHostUrl(host);
  if (!base) return null;
  const url = new URL(base.toString());
  url.pathname = `${pathPrefix(url.pathname)}/health`;
  url.search = '';
  url.hash = '';
  return url.toString();
};

export const matchesDirectSessionHost = (host, rawUrl) => {
  const target = normalizeDirectSessionUrl(rawUrl);
  const base = directSessionHostUrl(host);
  if (!target || !base || target.origin !== base.origin) return false;
  return pathWithin(target.pathname, pathPrefix(base.pathname));
};

export const findDirectSessionHost = (hosts, rawUrl, optInHostIds) => {
  const target = normalizeDirectSessionUrl(rawUrl);
  if (!target) return null;
  let best = null;
  let bestPrefixLength = -1;
  for (const host of Array.isArray(hosts) ? hosts : []) {
    if (!directSessionOptIn(host, optInHostIds)) continue;
    const base = directSessionHostUrl(host);
    if (!base || base.origin !== target.origin) continue;
    const prefix = pathPrefix(base.pathname);
    if (!pathWithin(target.pathname, prefix)) continue;
    if (prefix.length > bestPrefixLength) {
      best = host;
      bestPrefixLength = prefix.length;
    }
  }
  return best;
};

export const normalizeDirectSessionSocketUrl = (raw) => {
  const trimmed = stringValue(raw).trim();
  if (!trimmed) return null;
  try {
    const url = socketSchemeAsHttp(new URL(trimmed));
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
};

const DIRECT_SOCKET_ROUTES = new Set([
  '/api/dev-tunnel',
  '/api/dictation/ws',
  '/api/event/ws',
  '/api/global/event/ws',
  '/api/terminal/ws',
]);

const DIRECT_GUEST_SOCKET_ROUTE = /^\/api\/guests\/[a-z][a-z0-9-]*\/surface\/ws$/;
const DIRECT_SPACE_SOCKET_ROUTE = /^\/api\/spaces\/[0-9a-f]{12}\/(?:dev-tunnel|event\/ws|global\/event\/ws|terminal\/ws)$/;

export const directSessionAllowsWebSocketRoute = (host, rawUrl) => {
  const target = normalizeDirectSessionSocketUrl(rawUrl);
  if (!target) return false;
  const route = routePathForHost(host, target);
  if (!route) return false;
  return DIRECT_SOCKET_ROUTES.has(route)
    || DIRECT_GUEST_SOCKET_ROUTE.test(route)
    || DIRECT_SPACE_SOCKET_ROUTE.test(route);
};

export const directSessionRuntimeHostId = (runtimeKey) => {
  const key = stringValue(runtimeKey).trim();
  if (!key.startsWith('host:')) return null;
  const id = key.slice('host:'.length).trim();
  return id || null;
};

export const reportedDirectSessionServerId = (payload) => (
  z.object({ serverId: z.string().optional() }).safeParse(payload).data?.serverId ?? ''
).trim();

export const classifyDirectSessionIdentity = ({
  expectedServerId,
  status = 0,
  ok = false,
  payload = null,
  redirected = false,
  failed = false,
}) => {
  if (!expectedServerId) return 'identity-unavailable';
  if (failed || redirected) return 'not-authenticated';
  if (status === 401 || status === 403) return 'not-authenticated';
  if (!ok) return 'unavailable';
  const reported = reportedDirectSessionServerId(payload);
  if (!reported) return 'wrong-service';
  return reported === expectedServerId ? 'verified' : 'identity-mismatch';
};

export const classifyDirectSessionDiscovery = ({
  status = 0,
  ok = false,
  payload = null,
  redirected = false,
  failed = false,
}) => {
  if (failed || redirected) return 'not-authenticated';
  if (status === 401 || status === 403) return 'not-authenticated';
  if (!ok) return 'unavailable';
  return reportedDirectSessionServerId(payload) ? 'discovered' : 'wrong-service';
};

export const sanitizeDirectSessionRequestHeaders = (headers) => {
  const result = {};
  for (const [rawName, rawValue] of headerEntries(headers)) {
    const name = rawName.trim();
    const value = rawValue.trim();
    if (!name || !value || /[\r\n:]/.test(name) || /[\r\n]/.test(value)) continue;
    if (DROPPED_REQUEST_HEADERS.has(name.toLowerCase())) continue;
    result[name] = value;
  }
  return result;
};

export const directSessionResponseHeaders = (headers) => {
  const result = [];
  for (const [rawName, rawValue] of headerEntries(headers)) {
    const name = rawName.trim().toLowerCase();
    if (!name || DROPPED_RESPONSE_HEADERS.has(name)) continue;
    result.push([name, rawValue]);
  }
  return result;
};

export const directSessionAllowsLoginWindowUrl = (raw) => {
  try {
    const url = new URL(String(raw));
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
};

export const isDirectSessionRedirectRefusal = (error) => (
  /redirect was cancelled|redirect policy was 'error'/i.test(error instanceof Error ? error.message : String(error ?? ''))
);

const textBodySchema = z.union([z.string(), z.instanceof(URLSearchParams)]);

export const directSessionBodyKind = (body) => {
  if (body === null || body === undefined) return 'none';
  return textBodySchema.safeParse(body).success ? 'text' : 'bytes';
};

const ASSET_EXTENSION_CLASSES = new Map([
  ['avif', 'image'], ['bmp', 'image'], ['gif', 'image'], ['ico', 'image'],
  ['jpeg', 'image'], ['jpg', 'image'], ['png', 'image'], ['svg', 'image'], ['webp', 'image'],
  ['aac', 'media'], ['flac', 'media'], ['m4a', 'media'], ['m4v', 'media'],
  ['mov', 'media'], ['mp3', 'media'], ['mp4', 'media'], ['oga', 'media'],
  ['ogg', 'media'], ['ogv', 'media'], ['wav', 'media'], ['webm', 'media'],
  ['eot', 'font'], ['otf', 'font'], ['ttf', 'font'], ['woff', 'font'], ['woff2', 'font'],
  ['pdf', 'pdf'],
]);

const RAW_FILE_ROUTE = '/api/fs/raw';
const PROJECT_UPLOAD_ROUTE = /^\/api\/source-control\/[^/]+\/uploads\//;
const GUEST_FILE_ROUTE = /^\/api\/guests\/([^/]+)\/([^/]+)$/;

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export const directAssetClassForPath = (rawPath) => {
  const name = String(rawPath || '').split(/[\\/]/).pop() || '';
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  return ASSET_EXTENSION_CLASSES.get(name.slice(dot + 1).toLowerCase()) ?? null;
};

const routePathForHost = (host, target) => {
  const base = directSessionHostUrl(host);
  if (!base || target.origin !== base.origin) return null;
  const prefix = pathPrefix(base.pathname);
  if (!pathWithin(target.pathname, prefix)) return null;
  const route = target.pathname.slice(prefix.length);
  return route.startsWith('/') ? route : `/${route}`;
};

export const directAssetClassForHostUrl = (host, rawUrl) => {
  const target = normalizeDirectSessionUrl(rawUrl);
  if (!target) return null;
  const route = routePathForHost(host, target);
  if (!route) return null;
  if (route === RAW_FILE_ROUTE) return directAssetClassForPath(target.searchParams.get('path') || '');
  if (PROJECT_UPLOAD_ROUTE.test(route)) {
    const kind = directAssetClassForPath(safeDecode(route));
    return kind === 'image' || kind === 'media' ? kind : null;
  }
  const guest = GUEST_FILE_ROUTE.exec(route);
  if (guest) return directAssetClassForPath(safeDecode(guest[2])) === 'image' ? 'image' : null;
  return null;
};

const DOCUMENT_GRANT_ROUTES = [
  [/^\/api\/fs\/preview\/([^/]+)\/(.+)$/, '/api/fs/preview/'],
  [/^\/api\/guest-files\/([^/]+)\/(.+)$/, '/api/guest-files/'],
];

export const directDocumentGrantForHostUrl = (host, rawUrl) => {
  const target = normalizeDirectSessionUrl(rawUrl);
  if (!target) return null;
  const route = routePathForHost(host, target);
  const base = directSessionHostUrl(host);
  if (!route || !base) return null;
  for (const [pattern, routePrefix] of DOCUMENT_GRANT_ROUTES) {
    const match = pattern.exec(route);
    if (!match) continue;
    const prefix = new URL(target.toString());
    prefix.pathname = `${pathPrefix(base.pathname)}${routePrefix}${match[1]}/`;
    prefix.search = '';
    prefix.hash = '';
    return { prefix: prefix.toString(), serverGrant: match[1], path: `/${match[2]}` };
  }
  return null;
};

const CLASS_CONTENT_TYPES = {
  image: (type) => type.startsWith('image/'),
  media: (type) => type.startsWith('audio/') || type.startsWith('video/') || type === 'application/ogg',
  font: (type) => type.startsWith('font/')
    || type.startsWith('application/font-')
    || type.startsWith('application/x-font-')
    || type === 'application/vnd.ms-fontobject',
  pdf: (type) => type === 'application/pdf',
};

const EXECUTABLE_CONTENT_TYPES = new Set([
  'application/ecmascript',
  'application/javascript',
  'application/xhtml+xml',
  'application/xml',
  'text/ecmascript',
  'text/html',
  'text/javascript',
  'text/xml',
]);

export const directAssetContentType = (raw) => String(raw || '').split(';')[0].trim().toLowerCase();

export const directAssetAllowsContentType = (className, rawContentType) => {
  const type = directAssetContentType(rawContentType);
  if (!type || EXECUTABLE_CONTENT_TYPES.has(type)) return false;
  return CLASS_CONTENT_TYPES[className]?.(type) === true;
};

export const directAssetAcceptIsDocument = (rawAccept) => {
  const accept = String(rawAccept || '').toLowerCase();
  return accept.includes('text/html') || accept.includes('application/xhtml+xml');
};

const ASSET_REQUEST_HEADERS = new Set(['accept', 'accept-language', 'if-range', 'range']);

export const directAssetRequestHeaders = (headers) => {
  const result = {};
  for (const [rawName, rawValue] of headerEntries(headers)) {
    const name = rawName.trim();
    const value = rawValue.trim();
    if (!name || !value || /[\r\n:]/.test(name) || /[\r\n]/.test(value)) continue;
    if (!ASSET_REQUEST_HEADERS.has(name.toLowerCase())) continue;
    result[name] = value;
  }
  return result;
};

const ASSET_RESPONSE_HEADERS = new Set(['accept-ranges', 'content-length', 'content-range', 'content-type', 'etag', 'last-modified']);

export const directAssetResponseHeaders = (headers) => {
  const entries = headerEntries(headers);
  const encoded = entries.some(([rawName]) => rawName.trim().toLowerCase() === 'content-encoding');
  const result = [];
  for (const [rawName, rawValue] of entries) {
    const name = rawName.trim().toLowerCase();
    if (!ASSET_RESPONSE_HEADERS.has(name)) continue;
    if (name === 'content-length' && encoded) continue;
    result.push([name, rawValue]);
  }
  result.push(['cache-control', 'no-store']);
  result.push(['content-security-policy', "default-src 'none'"]);
  result.push(['x-content-type-options', 'nosniff']);
  return result;
};

export const directAssetStatusAllowed = (status) => status === 200 || status === 206 || status === 416;

export { directAssetToken, directAssetUrl } from './direct-asset-scheme.mjs';
