import { getLocalRuntimeUrlAuthTokenSync, getRuntimeExtraHeadersSync, getRuntimeUrlAuthTokenSync } from '@/lib/runtime-auth';

type QueryValue = string | number | boolean | null | undefined;

export type RuntimeUrlQuery = Record<string, QueryValue> | URLSearchParams;

interface RuntimeUrlConfig {
  apiBaseUrl?: string | null;
  realtimeBaseUrl?: string | null;
  currentHref?: () => string;
}

export interface RuntimeUrlResolver {
  api(path: string, query?: RuntimeUrlQuery): string;
  authenticatedAsset(path: string, query?: RuntimeUrlQuery): string;
  assetWithUrlToken(path: string, token: string, query?: RuntimeUrlQuery): string;
  auth(path: string, query?: RuntimeUrlQuery): string;
  health(query?: RuntimeUrlQuery): string;
  rawFile(path: string, options?: { download?: boolean; allowOutsideWorkspace?: boolean; outsideFileGrant?: string }): string;
  sse(path: string, query?: RuntimeUrlQuery): string;
  websocket(path: string, query?: RuntimeUrlQuery): string;
  sameOriginCookieWebSocket?(path: string, query?: RuntimeUrlQuery): string | null;
}

const ABSOLUTE_URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//i;

const normalizePath = (path: string): string => {
  const trimmed = path.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

const normalizeBaseUrl = (value: string | null | undefined): string => {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\/+$/, '');
};

const readInjectedApiBaseUrl = (): string => {
  if (typeof window === 'undefined') return '';
  const injected = (window as typeof window & { __OPENCHAMBER_API_BASE_URL__?: string }).__OPENCHAMBER_API_BASE_URL__;
  return normalizeBaseUrl(injected);
};

const readInjectedBasePath = (): string => {
  if (typeof window === 'undefined') return '';
  // SAFETY: the server and the dev HTML transform write this global; the type check below narrows it.
  const injected = (window as typeof window & { __OPENCHAMBER_BASE_PATH__?: string }).__OPENCHAMBER_BASE_PATH__;
  if (typeof injected !== 'string') return '';
  const trimmed = injected.trim();
  if (!trimmed || trimmed === '/') return '';
  return (trimmed.startsWith('/') ? trimmed : `/${trimmed}`).replace(/\/+$/, '');
};

export const withRuntimeBasePath = (path: string): string => {
  const basePath = readInjectedBasePath();
  if (!basePath || /^[a-z][a-z\d+.-]*:/i.test(path)) return path;
  return path.startsWith('/') ? `${basePath}${path}` : `${basePath}/${path}`;
};

export const stripRuntimeBasePath = (path: string): string => {
  const basePath = readInjectedBasePath();
  if (!basePath) return path;
  if (path === basePath) return '/';
  if (path.startsWith(`${basePath}/`)) return path.slice(basePath.length);
  return path;
};

const readInjectedLocalOrigin = (): string => {
  if (typeof window === 'undefined') return '';
  const injected = (window as typeof window & { __OPENCHAMBER_LOCAL_ORIGIN__?: string }).__OPENCHAMBER_LOCAL_ORIGIN__;
  return normalizeBaseUrl(injected);
};

const hasRuntimeExtraHeaders = (): boolean => Object.keys(getRuntimeExtraHeadersSync()).length > 0;

const currentHref = (config: RuntimeUrlConfig): string => {
  const configured = config.currentHref?.();
  if (configured) return configured;
  if (typeof window !== 'undefined') {
    const location: Location | undefined = window.location;
    return location?.href || location?.origin || '';
  }
  return '';
};

const appendQuery = (url: URL, query?: RuntimeUrlQuery): void => {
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

const appendRelativeQuery = (path: string, query?: RuntimeUrlQuery): string => {
  if (!query) return path;
  const params = new URLSearchParams();
  appendQuery({ searchParams: params } as URL, query);
  const serialized = params.toString();
  if (!serialized) return path;
  return path.includes('?') ? `${path}&${serialized}` : `${path}?${serialized}`;
};

const buildHttpUrl = (baseUrl: string, path: string, query?: RuntimeUrlQuery): string => {
  if (ABSOLUTE_URL_PATTERN.test(path)) {
    const url = new URL(path);
    appendQuery(url, query);
    return url.toString();
  }

  const normalizedPath = normalizePath(path);
  if (!baseUrl) {
    return appendRelativeQuery(withRuntimeBasePath(normalizedPath), query);
  }

  const base = new URL(baseUrl);
  const url = new URL(`${base.origin}${base.pathname.replace(/\/+$/, '')}${normalizedPath}`);
  appendQuery(url, query);
  return url.toString();
};

const socketNeutralOrigin = (url: URL): string => {
  if (url.protocol === 'ws:') return `http://${url.host}`;
  if (url.protocol === 'wss:') return `https://${url.host}`;
  return url.origin;
};

const withUrlAuth = (
  urlValue: string,
  token: string = getRuntimeUrlAuthTokenSync(),
  runtimeOrigins?: () => ReadonlySet<string>,
): string => {
  if (!token) return urlValue;

  const absolute = ABSOLUTE_URL_PATTERN.test(urlValue);
  const url = absolute ? new URL(urlValue) : new URL(urlValue, 'http://openchamber.local');
  if (absolute && runtimeOrigins) {
    const origin = socketNeutralOrigin(url);
    if (origin === 'null' || !runtimeOrigins().has(origin)) return urlValue;
  }
  url.searchParams.set('oc_url_token', token);
  if (absolute) return url.toString();
  return `${url.pathname}${url.search}${url.hash}`;
};

const toWebSocketUrl = (candidate: string, config: RuntimeUrlConfig): string => {
  const url = ABSOLUTE_URL_PATTERN.test(candidate)
    ? new URL(candidate)
    : new URL(candidate, currentHref(config));
  if (url.protocol === 'ws:' || url.protocol === 'wss:') {
    return url.toString();
  }
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
};

const sameOriginWebSocket = (candidate: string, config: RuntimeUrlConfig): string | null => {
  if (hasRuntimeExtraHeaders()) return null;
  try {
    const page = new URL(currentHref(config));
    const socket = new URL(toWebSocketUrl(candidate, config));
    const expectedProtocol = page.protocol === 'https:' ? 'wss:' : page.protocol === 'http:' ? 'ws:' : '';
    if (!expectedProtocol || socket.protocol !== expectedProtocol) return null;
    if (socket.host !== page.host) return null;
    return socket.toString();
  } catch {
    return null;
  }
};

const toRealtimeProxyUrl = (kind: 'sse' | 'ws', targetUrl: string, config: RuntimeUrlConfig): string | null => {
  if (!hasRuntimeExtraHeaders()) return null;
  const localOrigin = readInjectedLocalOrigin();
  if (!localOrigin) return null;
  try {
    const proxy = new URL(`/api/openchamber/realtime-proxy/${kind === 'sse' ? 'sse' : 'ws'}`, `${localOrigin}/`);
    proxy.searchParams.set('url', targetUrl);
    const localToken = getLocalRuntimeUrlAuthTokenSync(localOrigin);
    if (localToken) proxy.searchParams.set('oc_url_token', localToken);
    if (kind === 'ws') {
      proxy.protocol = proxy.protocol === 'https:' ? 'wss:' : 'ws:';
      return toWebSocketUrl(proxy.toString(), config);
    }
    return proxy.toString();
  } catch {
    return null;
  }
};

export const createRuntimeUrlResolver = (config: RuntimeUrlConfig = {}): RuntimeUrlResolver & Required<Pick<RuntimeUrlResolver, 'sameOriginCookieWebSocket'>> => {
  const configuredApiBaseUrl = normalizeBaseUrl(config.apiBaseUrl);
  const configuredRealtimeBaseUrl = normalizeBaseUrl(config.realtimeBaseUrl);

  const apiBaseUrl = (): string => configuredApiBaseUrl || readInjectedApiBaseUrl();
  const realtimeBaseUrl = (): string => configuredRealtimeBaseUrl || apiBaseUrl();

  const http = (path: string, query?: RuntimeUrlQuery): string => buildHttpUrl(apiBaseUrl(), path, query);
  const realtime = (path: string, query?: RuntimeUrlQuery): string => buildHttpUrl(realtimeBaseUrl(), path, query);

  const runtimeOrigins = (): ReadonlySet<string> => {
    const origins = new Set<string>();
    const add = (value: string) => {
      if (!ABSOLUTE_URL_PATTERN.test(value)) return;
      try {
        const origin = socketNeutralOrigin(new URL(value));
        if (origin !== 'null') origins.add(origin);
      } catch {
        void 0;
      }
    };
    add(apiBaseUrl());
    add(realtimeBaseUrl());
    add(readInjectedLocalOrigin());
    add(currentHref(config));
    return origins;
  };

  return {
    api: http,
    authenticatedAsset: (path, query) => withUrlAuth(http(path, query), undefined, runtimeOrigins),
    assetWithUrlToken: (path, token, query) => withUrlAuth(http(path, query), token, runtimeOrigins),
    auth: http,
    health: (query) => http('/health', query),
    rawFile: (path, options) => http('/api/fs/raw', {
      path,
      download: options?.download === true ? true : undefined,
      allowOutsideWorkspace: options?.allowOutsideWorkspace === true ? true : undefined,
      outsideFileGrant: options?.outsideFileGrant,
    }),
    sse: (path, query) => {
      const target = withUrlAuth(realtime(path, query), undefined, runtimeOrigins);
      return toRealtimeProxyUrl('sse', target, config) || target;
    },
    websocket: (path, query) => {
      const target = toWebSocketUrl(withUrlAuth(realtime(path, query), undefined, runtimeOrigins), config);
      return toRealtimeProxyUrl('ws', target, config) || target;
    },
    sameOriginCookieWebSocket: (path, query) => sameOriginWebSocket(realtime(path, query), config),
  };
};

let activeRuntimeUrlResolver: RuntimeUrlResolver = createRuntimeUrlResolver();

export const getRuntimeUrlResolver = (): RuntimeUrlResolver => activeRuntimeUrlResolver;

export const setRuntimeUrlResolver = (resolver: RuntimeUrlResolver): void => {
  activeRuntimeUrlResolver = resolver;
};

export const configureRuntimeUrlResolver = (config: RuntimeUrlConfig): RuntimeUrlResolver => {
  activeRuntimeUrlResolver = createRuntimeUrlResolver(config);
  return activeRuntimeUrlResolver;
};
