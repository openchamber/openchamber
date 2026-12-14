import { randomBytes } from 'node:crypto';

import { directDocumentOrigin, directDocumentUrl, parseDirectDocumentUrl } from './direct-document-scheme.mjs';
import {
  directSessionHostId,
  directSessionRuntimeHostId,
  isDirectSessionRedirectRefusal,
} from './direct-session-policy.mjs';
import { trackedStreamBody } from './direct-stream-body.mjs';

const headerEntries = (headers) => {
  if (headers instanceof Headers) return [...headers.entries()];
  if (Array.isArray(headers)) return headers;
  if (headers) return Object.entries(headers);
  return [];
};

const DOCUMENT_REQUEST_HEADERS = new Set([
  'accept',
  'accept-language',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'range',
]);

export const documentRequestHeaders = (headers) => {
  const result = {};
  for (const [rawName, rawValue] of headerEntries(headers)) {
    const name = String(rawName || '').trim();
    const value = String(rawValue ?? '').trim();
    if (!name || !value || /[\r\n:]/.test(name) || /[\r\n]/.test(value)) continue;
    if (!DOCUMENT_REQUEST_HEADERS.has(name.toLowerCase())) continue;
    result[name] = value;
  }
  return result;
};

const DOCUMENT_RESPONSE_HEADERS = new Set([
  'accept-ranges',
  'access-control-allow-origin',
  'cache-control',
  'content-disposition',
  'content-length',
  'content-range',
  'content-security-policy',
  'content-type',
  'etag',
  'expires',
  'last-modified',
  'pragma',
  'vary',
  'x-content-type-options',
]);

const cspSource = (token, { origin, serverGrant }) => {
  if (!token || token.startsWith("'")) return token;
  try {
    const url = new URL(token);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return token;
    if (url.pathname !== `/api/guest-files/${serverGrant}/`) return token;
    return origin;
  } catch {
    return token;
  }
};

export const translateDirectDocumentCsp = (policy, { origin = '', serverGrant = '' } = {}) => {
  const value = String(policy || '');
  if (!value || !origin || !serverGrant) return value;
  return value
    .split(';')
    .map((directive) => directive.trim().split(/\s+/).filter(Boolean)
      .map((token) => cspSource(token, { origin, serverGrant }))
      .join(' '))
    .filter(Boolean)
    .join('; ');
};

export const documentResponseHeaders = (headers, csp = {}) => {
  const entries = headerEntries(headers);
  const encoded = entries.some(([rawName]) => String(rawName || '').trim().toLowerCase() === 'content-encoding');
  const result = [];
  for (const [rawName, rawValue] of entries) {
    const name = String(rawName || '').trim().toLowerCase();
    if (!DOCUMENT_RESPONSE_HEADERS.has(name)) continue;
    if (name === 'content-length' && encoded) continue;
    result.push([name, name === 'content-security-policy' ? translateDirectDocumentCsp(rawValue, csp) : rawValue]);
  }
  return result;
};

const decodeSegment = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

export const resolveDirectDocumentUpstream = (prefixUrl, pathname, search = '') => {
  let prefix;
  try {
    prefix = new URL(prefixUrl);
  } catch {
    return null;
  }
  if (!prefix.pathname.endsWith('/')) return null;
  const raw = String(pathname || '/');
  if (!raw.startsWith('/')) return null;
  const kept = [];
  for (const segment of raw.slice(1).split('/')) {
    const decoded = decodeSegment(segment);
    if (decoded === null || decoded === '.' || decoded === '..') return null;
    if (/[/\\\0]/.test(decoded)) return null;
    kept.push(segment);
  }
  const suffix = kept.join('/');
  const query = String(search || '');
  if (/[\r\n\0#]/.test(query)) return null;
  let target;
  try {
    target = new URL(`${prefix.pathname}${suffix}${query}`, prefix.origin);
  } catch {
    return null;
  }
  if (target.origin !== prefix.origin) return null;
  if (target.pathname !== prefix.pathname && !target.pathname.startsWith(prefix.pathname)) return null;
  return target;
};

export const createDirectDocumentGrants = ({
  appSession = null,
  hostForUrl = () => null,
  hostById = () => null,
  isOptedIn = () => false,
  recordFor = () => null,
  recordById = () => null,
  matchesHost = () => false,
  isTrustedAppWindow = () => false,
  documentGrantForHostUrl = () => null,
  runtimeKeyFor = () => '',
  now = () => Date.now(),
  ttlMs = 10 * 60_000,
  limit = 200,
  log = console,
} = {}) => {
  const grants = new Map();
  const requests = new Map();
  let closed = false;

  const abortRequests = (tokens) => {
    for (const token of tokens) {
      const controllers = requests.get(token);
      if (!controllers) continue;
      requests.delete(token);
      for (const controller of controllers) {
        try {
          controller.abort();
        } catch {
        }
      }
    }
  };

  const retire = (predicate) => {
    const retired = [];
    for (const [token, grant] of grants) {
      if (!predicate(grant)) continue;
      grants.delete(token);
      retired.push(token);
    }
    abortRequests(retired);
  };

  const prune = () => {
    const timestamp = now();
    for (const [token, grant] of grants) {
      if (grant.expiresAt <= timestamp) grants.delete(token);
    }
    while (grants.size >= limit) {
      let oldest = null;
      for (const [token, grant] of grants) {
        if (!oldest || grant.expiresAt < oldest.grant.expiresAt) oldest = { token, grant };
      }
      if (!oldest) return;
      grants.delete(oldest.token);
    }
  };

  const mint = ({ senderFrame = null, senderWebContents = null, url = '' } = {}) => {
    if (closed || !appSession) return null;
    if (!senderFrame || senderFrame.parent) return null;
    if (!senderWebContents || senderWebContents.session !== appSession) return null;
    if (!isTrustedAppWindow(senderWebContents)) return null;
    const host = hostForUrl(url);
    if (!host) return null;
    const runtimeHostId = directSessionRuntimeHostId(runtimeKeyFor(senderWebContents));
    if (runtimeHostId && runtimeHostId !== directSessionHostId(host)) return null;
    const route = documentGrantForHostUrl(host, url);
    if (!route) return null;
    const record = recordFor(host);
    if (!record?.session) return null;
    prune();
    const token = randomBytes(24).toString('hex');
    const timestamp = now();
    grants.set(token, {
      token,
      hostId: record.hostId,
      prefix: route.prefix,
      serverGrant: route.serverGrant,
      generation: record.generation,
      senderId: senderWebContents.id ?? null,
      expiresAt: timestamp + ttlMs,
    });
    return directDocumentUrl(token, route.path);
  };

  const refuse = (status) => new Response(null, { status });

  const handleRequest = async (request) => {
    if (closed) return refuse(403);
    const parsed = parseDirectDocumentUrl(request?.url);
    if (!parsed) return refuse(403);
    const grant = grants.get(parsed.token);
    if (!grant || grant.expiresAt <= now()) {
      if (grant) grants.delete(parsed.token);
      return refuse(403);
    }
    const host = hostById(grant.hostId);
    const record = recordById(grant.hostId);
    if (
      !record?.session
      || record.generation !== grant.generation
      || !host
      || !isOptedIn(grant.hostId)
      || !matchesHost(host, grant.prefix)
    ) {
      grants.delete(parsed.token);
      return refuse(403);
    }
    const method = String(request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return refuse(405);
    const upstreamUrl = resolveDirectDocumentUpstream(grant.prefix, parsed.pathname, parsed.search);
    if (!upstreamUrl) return refuse(403);

    grant.expiresAt = now() + ttlMs;
    const controller = new AbortController();
    const controllers = requests.get(parsed.token) ?? new Set();
    controllers.add(controller);
    requests.set(parsed.token, controllers);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      controllers.delete(controller);
      if (controllers.size === 0) requests.delete(parsed.token);
    };

    let upstream;
    try {
      upstream = await record.session.fetch(upstreamUrl.toString(), {
        method,
        headers: documentRequestHeaders(request.headers),
        credentials: 'include',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (error) {
      finish();
      if (controller.signal.aborted) return refuse(403);
      log.warn?.('[direct-document] request failed:', error?.message || error);
      return refuse(isDirectSessionRedirectRefusal(error) ? 403 : 502);
    }

    const status = upstream.status;
    if (status === 401 || status === 403) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuse(403);
    }
    if (status !== 200 && status !== 206 && status !== 304 && status !== 416) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuse(502);
    }
    if (status === 416 && !upstream.headers.get('content-range')) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuse(502);
    }
    if (status === 206 && !upstream.headers.get('content-range')) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuse(502);
    }

    const headers = documentResponseHeaders([...upstream.headers], {
      origin: directDocumentOrigin(grant.token),
      serverGrant: grant.serverGrant,
    });
    const body = method === 'HEAD' || !upstream.body || status === 304 ? null : trackedStreamBody(upstream.body, controller, finish);
    if (!body) finish();
    return new Response(body, { status, headers });
  };

  const retireHost = (hostId) => retire((grant) => grant.hostId === String(hostId || ''));
  const retireSender = (senderId) => retire((grant) => grant.senderId === senderId);
  const retireHostForSender = (hostId, senderId) => retire((grant) => grant.hostId === String(hostId || '') && grant.senderId === senderId);
  const closeAll = () => {
    closed = true;
    retire(() => true);
  };

  return { closeAll, handleRequest, mint, retireHost, retireHostForSender, retireSender };
};
