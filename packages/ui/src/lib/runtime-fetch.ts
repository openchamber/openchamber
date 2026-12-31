import { recordRuntimeRequestDirectory } from './directoryRequests';
import { askForHeldDeltas } from './relay/held-deltas';
import { getActiveRelayTunnel } from './relay/runtime-tunnel';
import type { RelayTunnelClient } from './relay/tunnel-client';
import { TUNNEL_PARSE_BASE } from './relay/tunnel-payloads';
import { buildRuntimeAuthHeaders, getRuntimeExtraHeadersSync, isRuntimeRelayPending } from './runtime-auth';
import { observeRuntimeAuthResponse } from './runtime-auth-expiry';
import { isOtherRuntimeServer, recheckRuntimeServerAfterFailure, recheckRuntimeServerAfterRefusal } from './runtime-server-identity';
import { subscribeRuntimeEndpointChanged } from './runtime-switch';
import { getRuntimeUrlResolver, type RuntimeUrlQuery } from './runtime-url';
import { fetchBypassingRuntimeBridge, keepUnbridgedFetch } from './unbridged-fetch';
import { isVSCodeBootstrapPresent } from './vscodeBootstrap';
import { remoteDirectoryHeaders } from './locations/location';

export { fetchBypassingRuntimeBridge } from './unbridged-fetch';

export interface RuntimeFetchOptions extends RequestInit {
  unanswered?: boolean;
  query?: RuntimeUrlQuery;
  directory?: string | null;
  isCurrentVisit?: () => boolean;
  onUploadProgress?: (loaded: number, total: number) => void;
}

const shouldResolveApiPath = (input: string): boolean => {
  return input.startsWith('/api/') || input === '/api' || input.startsWith('/auth/') || input === '/auth' || input === '/health';
};

const getCurrentOrigin = (): string => {
  if (typeof window === 'undefined') return '';
  return window.location.origin || '';
};

const isCurrentWindowUrl = (url: URL): boolean => {
  if (typeof window === 'undefined') return false;
  const currentOrigin = getCurrentOrigin();
  if (currentOrigin && url.origin === currentOrigin) return true;
  try {
    const current = new URL(window.location.href || currentOrigin);
    return url.protocol === current.protocol && url.host === current.host;
  } catch {
    return false;
  }
};

const isAbsoluteUrl = (value: string): boolean => /^[a-z][a-z\d+.-]*:\/\//i.test(value);

const isNgrokHost = (hostname: string): boolean =>
  /(^|\.)ngrok(?:-free)?\.(?:app|dev|io)$/i.test(hostname);

export const addRuntimeProxyHeaders = (url: string, headers: Headers): Headers => {
  try {
    if (isNgrokHost(new URL(url).hostname) && !headers.has('ngrok-skip-browser-warning')) {
      headers.set('ngrok-skip-browser-warning', 'openchamber');
    }
  } catch {
    // Relative and non-HTTP runtime paths do not need proxy-specific headers.
  }
  return headers;
};

const appendRuntimeQuery = (url: URL, query?: RuntimeUrlQuery): void => {
  if (!query) return;
  if (query instanceof URLSearchParams) {
    for (const [key, value] of query) url.searchParams.append(key, value);
    return;
  }
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue;
    url.searchParams.set(key, String(value));
  }
};

const hasDirectoryHeader = (headers: HeadersInit | undefined): boolean => {
  if (!headers) return false;
  if (headers instanceof Headers) return headers.has('x-opencode-directory');
  const entries: Iterable<[string, string]> = Array.isArray(headers) ? headers : Object.entries(headers);
  for (const [key] of entries) {
    if (key.toLowerCase() === 'x-opencode-directory') return true;
  }
  return false;
};

const withRemoteDirectory = (input: string | URL | Request, init: RuntimeFetchOptions, directory: string | null | undefined): RuntimeFetchOptions => {
  const remoteHeaders = remoteDirectoryHeaders(directory);
  if (remoteHeaders === null || hasDirectoryHeader(init.headers)) return init;
  if (input instanceof Request && input.headers.has('x-opencode-directory')) return init;
  const own: [string, string][] = !init.headers ? []
    : init.headers instanceof Headers ? Array.from(init.headers.entries())
    : Array.isArray(init.headers) ? init.headers : Object.entries(init.headers);
  return { ...init, headers: [...own, ...Object.entries(remoteHeaders)] };
};

const activeRuntimeServiceRoot = (): string | null => {
  const apiBase = getRuntimeUrlResolver().api('/api');
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(apiBase)) return null;
  const base = new URL(apiBase);
  return `${base.origin}${base.pathname.replace(/\/api$/, '')}`;
};

const activeRuntimeServicePath = (url: URL): string | null => {
  try {
    const root = activeRuntimeServiceRoot();
    if (!root) return null;
    const rootUrl = new URL(root);
    if (url.origin !== rootUrl.origin) return null;
    const prefix = rootUrl.pathname.replace(/\/+$/, '');
    if (!prefix) return url.pathname;
    if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) return null;
    return url.pathname.slice(prefix.length) || '/';
  } catch {
    return null;
  }
};

const isActiveRuntimeServiceUrl = (url: URL): boolean => {
  const path = activeRuntimeServicePath(url);
  return path !== null && shouldResolveApiPath(path);
};

const shouldResolveFetchInput = (input: string): boolean => {
  if (shouldResolveApiPath(input)) return true;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(input)) return false;
  try {
    const url = new URL(input);
    return isCurrentWindowUrl(url) && shouldResolveApiPath(url.pathname);
  } catch {
    return false;
  }
};

const isRuntimeApiInput = (input: string | URL | Request): boolean => {
  const raw = input instanceof Request ? input.url : input.toString();
  return shouldResolveFetchInput(raw);
};

const buildRuntimeFetchUrlFromAbsolute = (input: string, query?: RuntimeUrlQuery): string => {
  try {
    const url = new URL(input);
    if (!isCurrentWindowUrl(url)) return input;
    const rewritten = buildRuntimeFetchUrl(`${url.pathname}${url.search}`, query);
    if (!isAbsoluteUrl(rewritten) && (url.protocol === 'http:' || url.protocol === 'https:')) {
      appendRuntimeQuery(url, query);
      return url.toString();
    }
    return url.hash ? `${rewritten}${url.hash}` : rewritten;
  } catch {
    return input;
  }
};

export const buildRuntimeFetchUrl = (input: string, query?: RuntimeUrlQuery): string => {
  if (input === '/health') return getRuntimeUrlResolver().health(query);
  if (input.startsWith('/auth/') || input === '/auth') return getRuntimeUrlResolver().auth(input, query);
  if (shouldResolveApiPath(input)) return getRuntimeUrlResolver().api(input, query);
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) return buildRuntimeFetchUrlFromAbsolute(input, query);
  return input;
};

const shouldAttachRuntimeAuth = (input: string | URL | Request): boolean => {
  const raw = input instanceof Request ? input.url : input.toString();
  if (!isAbsoluteUrl(raw)) {
    return shouldResolveApiPath(raw);
  }

  try {
    return isActiveRuntimeServiceUrl(new URL(raw));
  } catch {
    return false;
  }
};

const credentialRedirectPolicy = (input: string | URL | Request, init?: RequestInit): RequestInit | undefined => {
  if (isOtherRuntimeServer() && !getActiveRelayTunnel() && shouldAttachRuntimeAuth(input)) return { ...init, credentials: 'omit', redirect: 'error' };
  return Object.keys(getRuntimeExtraHeadersSync()).length > 0 && shouldAttachRuntimeAuth(input)
    ? { ...init, redirect: 'error' }
    : init;
};

const uploadResponse = (xhr: XMLHttpRequest): Response => {
  const headers = new Headers();
  for (const line of xhr.getAllResponseHeaders().split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
  }
  const { status, statusText } = xhr;
  const body = status === 204 || status === 205 || status === 304 ? null : xhr.response;
  return new Response(body, { status, statusText, headers });
};

const uploadAbortError = () => new DOMException('Upload aborted.', 'AbortError');

interface DirectUpload {
  method: string;
  headers: Headers;
  body: Blob;
  credentials: RequestCredentials;
  signal?: AbortSignal | null;
  isCurrentVisit?: () => boolean;
  onUploadProgress: (loaded: number, total: number) => void;
}

const uploadBlob = (url: string, upload: DirectUpload): Promise<Response> => new Promise((resolve, reject) => {
  const { body, signal, isCurrentVisit, onUploadProgress } = upload;
  const aborted = () => reject(uploadAbortError());
  if (signal?.aborted) return aborted();
  const xhr = new XMLHttpRequest();
  const abort = () => xhr.abort();
  xhr.upload.onprogress = ({ loaded }) => {
    if (isCurrentVisit?.() === false) return abort();
    onUploadProgress(Math.min(loaded, body.size), body.size);
  };
  xhr.open(upload.method, url);
  xhr.withCredentials = upload.credentials === 'include';
  xhr.responseType = 'arraybuffer';
  upload.headers.forEach((value, key) => xhr.setRequestHeader(key, value));
  xhr.onabort = aborted;
  xhr.onerror = xhr.ontimeout = () => reject(new TypeError('Upload failed.'));
  xhr.onload = () => {
    if (isCurrentVisit?.() === false) return aborted();
    try {
      resolve(uploadResponse(xhr));
    } catch (error) {
      reject(error);
    }
  };
  const unsubscribe = isCurrentVisit && subscribeRuntimeEndpointChanged(() => {
    if (!isCurrentVisit()) abort();
  });
  signal?.addEventListener('abort', abort, { once: true });
  const cleanup = () => {
    signal?.removeEventListener('abort', abort);
    unsubscribe?.();
  };
  xhr.onloadend = cleanup;
  try {
    xhr.send(body);
  } catch (error) {
    cleanup();
    reject(error);
  }
});

// external: https://fetch.spec.whatwg.org/#headers-class Headers values are ByteStrings; non-Latin-1 directory hints need marked encoding.
export const isLatin1Safe = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0xFF) return false;
  }
  return true;
};

export const sanitizeHeadersForBrowser = (init?: HeadersInit): [string, string][] | undefined => {
  if (!init) return undefined;
  const sourceEntries: [string, string][] = init instanceof Headers
    ? Array.from(init.entries())
    : Array.isArray(init)
      ? init
      : Object.entries(init);
  if (sourceEntries.length === 0) return undefined;
  const entries: [string, string][] = [];
  let dirty = false;
  let encodedDirectoryHint = false;
  for (const [key, value] of sourceEntries) {
    if (!isLatin1Safe(value)) {
      entries.push([key, encodeURIComponent(value)]);
      dirty = true;
      if (key.toLowerCase() === 'x-opencode-directory') encodedDirectoryHint = true;
    } else {
      entries.push([key, value]);
    }
  }
  if (encodedDirectoryHint) {
    entries.push(['x-opencode-directory-encoding', 'uri']);
  }
  return dirty ? entries : undefined;
};

const mergeHeaders = async (inputHeaders?: HeadersInit, initHeaders?: HeadersInit, attachAuth = true): Promise<Headers> => {
  const headers = new Headers(sanitizeHeadersForBrowser(inputHeaders) ?? inputHeaders);
  if (initHeaders) {
    new Headers(sanitizeHeadersForBrowser(initHeaders) ?? initHeaders).forEach((value, key) => headers.set(key, value));
  }
  if (!attachAuth) {
    return headers;
  }
  return buildRuntimeAuthHeaders(headers);
};

const appendPathQuery = (path: string, query?: RuntimeUrlQuery): string => {
  if (!query) return path;
  const url = new URL(path, TUNNEL_PARSE_BASE);
  appendRuntimeQuery(url, query);
  return `${url.pathname}${url.search}`;
};

const extractRelayPath = (input: string | URL | Request, query?: RuntimeUrlQuery): string | null => {
  const raw = input instanceof Request ? input.url : input.toString();
  if (!isAbsoluteUrl(raw)) {
    if (!shouldResolveApiPath(raw)) return null;
    return appendPathQuery(raw, query);
  }
  try {
    const url = new URL(raw);
    if (!isCurrentWindowUrl(url) || !shouldResolveApiPath(url.pathname)) return null;
    appendRuntimeQuery(url, query);
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
};

const tryRelayFetch = async (
  input: string | URL | Request,
  requestInit: RequestInit,
): Promise<Response | null> => {
  const relay = getActiveRelayTunnel();
  if (!relay) return null;
  const path = extractRelayPath(input);
  if (path === null) return null;
  const inputHeaders = input instanceof Request ? input.headers : undefined;
  const headers = await mergeHeaders(inputHeaders, requestInit.headers, true);
  if (input instanceof Request) {
    return relay.fetch(input, { ...requestInit, headers });
  }
  return relay.fetch(path, { ...requestInit, headers });
};

const resolveRuntimeFetchInput = (input: string | URL | Request, query?: RuntimeUrlQuery): string | URL | Request => {
  if (typeof input === 'string') {
    return buildRuntimeFetchUrl(input, query);
  }

  if (input instanceof URL) {
    return buildRuntimeFetchUrl(input.toString(), query);
  }

  const target = buildRuntimeFetchUrl(input.url, query);
  return target === input.url ? input : new Request(target, input);
};

export const fetchThroughTunnel = (
  tunnel: Pick<RelayTunnelClient, 'fetch'>,
  path: string,
  { directory, ...init }: Pick<RuntimeFetchOptions, 'method' | 'headers' | 'body' | 'signal' | 'directory'>,
  token: string | undefined,
): Promise<Response> => {
  const requestInit = withRemoteDirectory(path, init, directory);
  const headers = new Headers(sanitizeHeadersForBrowser(requestInit.headers) ?? requestInit.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return tunnel.fetch(path, { ...requestInit, headers });
};

const COALESCE_READ_PATH = /\/api\/(config|path|app\/agents|agent|project|command)(\b|\/|\?|$)/;
const READ_COALESCE = new Map<string, Promise<Response>>();

// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/server OpenCode scopes config reads by x-opencode-directory, so coalescing includes that header.
const coalesceReadKey = (method: string, url: string, hasSignal: boolean, headers: Headers): string | null => {
  if (hasSignal) return null;
  if (method !== 'GET') return null;
  if (url.includes('/event')) return null;
  if (url.includes('/api/config/settings')) return null;
  if (!COALESCE_READ_PATH.test(url)) return null;
  return `GET ${url}\u0000${headers.get('x-opencode-directory') ?? ''}\u0000${headers.get('x-openchamber-settings-global') ?? ''}`;
};

type RuntimeRequestObserver = (request: { method: string; url: string; status: number | null; durationMs: number }) => void;
let runtimeRequestObserver: RuntimeRequestObserver | null = null;

export const setRuntimeRequestObserver = (observer: RuntimeRequestObserver | null): void => {
  runtimeRequestObserver = observer;
};

export const runtimeFetch = async (input: string | URL | Request, init: RuntimeFetchOptions = {}): Promise<Response> => {
  const { query, directory, isCurrentVisit, unanswered, ...ownInit } = init;
  const requestInit = withRemoteDirectory(input, ownInit, directory);

  const relay = getActiveRelayTunnel();
  const resolver = isCurrentVisit ? getRuntimeUrlResolver() : null;
  const relayPath = relay ? extractRelayPath(input, query) : null;

  let doFetch: () => Promise<Response>;
  let url: string;
  let method: string;
  let scopeHeaders: Headers;
  if (relay && relayPath !== null) {
    const inputHeaders = input instanceof Request ? input.headers : undefined;
    const headers = await mergeHeaders(inputHeaders, requestInit.headers, true);
    askForHeldDeltas(relayPath, headers);
    if (unanswered && relay.notify) {
      await relay.notify(relayPath, { ...requestInit, headers });
      return Response.json({ ok: true });
    }
    doFetch = input instanceof Request
      ? () => relay.fetch(input, { ...requestInit, headers })
      : () => relay.fetch(relayPath, { ...requestInit, headers });
    scopeHeaders = headers;
    url = relayPath;
    method = String(requestInit.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  } else {
    if (isRuntimeRelayPending() && isRuntimeApiInput(input)) {
      throw new Error('Relay runtime is not connected');
    }
    const resolvedInput = resolveRuntimeFetchInput(input, query);
    const request = resolvedInput instanceof Request ? resolvedInput : undefined;
    const { body, onUploadProgress } = requestInit;
    const signal = requestInit.signal === undefined ? request?.signal : requestInit.signal;
    if (onUploadProgress && signal?.aborted) throw uploadAbortError();
    const beforeAuth = onUploadProgress ? credentialRedirectPolicy(resolvedInput, requestInit) : requestInit;
    const headers = await mergeHeaders(request?.headers, requestInit.headers, shouldAttachRuntimeAuth(resolvedInput));
    url = request?.url ?? String(resolvedInput);
    addRuntimeProxyHeaders(url, headers);
    const networkInit = credentialRedirectPolicy(resolvedInput, { ...beforeAuth, headers });
    scopeHeaders = headers;
    method = String(requestInit.method ?? request?.method ?? 'GET').toUpperCase();
    const credentials = networkInit?.credentials ?? request?.credentials ?? 'same-origin';
    if (onUploadProgress && body instanceof Blob && globalThis.XMLHttpRequest != null
      && !isVSCodeBootstrapPresent() && /^https?:/i.test(new URL(url, globalThis.window?.location?.href).protocol)
      && (networkInit?.redirect ?? request?.redirect ?? 'follow') === 'follow'
      && (requestInit.mode ?? request?.mode ?? 'cors') === 'cors' && credentials !== 'omit'
      && !(requestInit.integrity ?? request?.integrity)
      && method !== 'GET' && method !== 'HEAD') {
      doFetch = () => uploadBlob(url, { method, headers, body, credentials, signal, onUploadProgress, isCurrentVisit });
    } else {
      const send = isCurrentVisit && globalThis.fetch === installedRuntimeFetchBridge
        ? fetchBypassingRuntimeBridge
        : globalThis.fetch.bind(globalThis);
      doFetch = resolvedInput instanceof Request
        ? () => send(new Request(resolvedInput, networkInit))
        : () => send(resolvedInput, networkInit);
    }
  }

  if (isCurrentVisit) {
    if (!isCurrentVisit()) throw new DOMException('The server changed before the request was sent.', 'AbortError');
    if (relay !== getActiveRelayTunnel() || resolver !== getRuntimeUrlResolver()) {
      return runtimeFetch(input, init);
    }
  }

  recordRuntimeRequestDirectory(scopeHeaders);
  const rawFetch = doFetch;
  const observer = runtimeRequestObserver;
  doFetch = async () => {
    const startedAt = observer ? performance.now() : 0;
    try {
      const response = await rawFetch();
      if (response.status === 401) recheckRuntimeServerAfterRefusal();
      if (isCurrentVisit?.() !== false) observeRuntimeAuthResponse(url, response.status);
      observer?.({ method, url, status: response.status, durationMs: performance.now() - startedAt });
      return response;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) recheckRuntimeServerAfterFailure();
      observer?.({ method, url, status: null, durationMs: performance.now() - startedAt });
      throw error;
    }
  };

  const hasSignal = requestInit.signal != null || input instanceof Request;

  const key = coalesceReadKey(method, url, hasSignal, scopeHeaders);
  if (!key) return doFetch();

  const existing = READ_COALESCE.get(key);
  if (existing) return existing.then((res) => res.clone());

  const pending = doFetch();
  READ_COALESCE.set(key, pending);
  pending.then(
    () => READ_COALESCE.delete(key),
    () => READ_COALESCE.delete(key),
  );
  return pending.then((res) => res.clone());
};

let runtimeFetchBridgeInstalled = false;
let installedRuntimeFetchBridge: typeof fetch | null = null;

export const readBundledTextAsset = async (url: string): Promise<string> => {
  const response = await fetchBypassingRuntimeBridge(url);
  if (!response.ok) throw new Error(`bundled asset answered ${response.status}`);
  return response.text();
};

export const installRuntimeFetchBridge = (): void => {
  if (runtimeFetchBridgeInstalled || typeof window === 'undefined') return;
  runtimeFetchBridgeInstalled = true;

  const originalFetch = window.fetch.bind(window);
  keepUnbridgedFetch(originalFetch);
  const nativeFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
    originalFetch(input, credentialRedirectPolicy(input, init));
  installedRuntimeFetchBridge = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const relayResponse = await tryRelayFetch(input, init ?? {});
    if (relayResponse) return relayResponse;
    if (isRuntimeRelayPending() && isRuntimeApiInput(input)) {
      throw new Error('Relay runtime is not connected');
    }
    if (typeof input === 'string') {
      if (!shouldResolveFetchInput(input)) {
        try {
          const url = new URL(input);
          if (isActiveRuntimeServiceUrl(url)) {
            const headers = await mergeHeaders(undefined, init?.headers);
            addRuntimeProxyHeaders(url.toString(), headers);
            return nativeFetch(input, { ...init, headers });
          }
        } catch {
          // Non-URL fetch inputs should fall through unchanged.
        }
        return nativeFetch(input, init);
      }
      const headers = await mergeHeaders(undefined, init?.headers);
      const target = buildRuntimeFetchUrl(input);
      addRuntimeProxyHeaders(target, headers);
      return nativeFetch(target, { ...init, headers });
    }

    if (input instanceof URL) {
      const raw = input.toString();
      if (!shouldResolveFetchInput(raw)) {
        if (isActiveRuntimeServiceUrl(input)) {
          const headers = await mergeHeaders(undefined, init?.headers);
          addRuntimeProxyHeaders(input.toString(), headers);
          return nativeFetch(input, { ...init, headers });
        }
        return nativeFetch(input, init);
      }
      const headers = await mergeHeaders(undefined, init?.headers);
      const target = buildRuntimeFetchUrl(raw);
      addRuntimeProxyHeaders(target, headers);
      return nativeFetch(target, { ...init, headers });
    }

    if (input instanceof Request) {
      if (!shouldResolveFetchInput(input.url)) {
        try {
          const url = new URL(input.url);
          if (isActiveRuntimeServiceUrl(url)) {
            const headers = await mergeHeaders(input.headers, init?.headers);
            addRuntimeProxyHeaders(url.toString(), headers);
            return nativeFetch(new Request(input, { ...init, headers }));
          }
        } catch {
          // Non-URL request inputs should fall through unchanged.
        }
        return nativeFetch(input, init);
      }
      const headers = await mergeHeaders(input.headers, init?.headers);
      const target = buildRuntimeFetchUrl(input.url);
      addRuntimeProxyHeaders(target, headers);
      const request = target === input.url ? input : new Request(target, input);
      return nativeFetch(new Request(request, { ...init, headers }));
    }

    return nativeFetch(input, init);
  };
  window.fetch = installedRuntimeFetchBridge;
};
