import http from 'node:http';
import { z } from 'zod';
import { isEnterpriseMode } from './enterprise-mode.js';
import { isString } from './shared/object-guards.js';

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1'];

export const BRACKETED_IPV6_LOOPBACK = '[::1]';

const nodeNoProxy = (noProxy: string) => noProxy === '*' ? noProxy : `${noProxy},${BRACKETED_IPV6_LOOPBACK}`;

const readVariable = (env: NodeJS.ProcessEnv, name: string) => String(env[name]?.trim() || env[name.toLowerCase()]?.trim() || '').trim();

type ProxyEnv = {
  NO_PROXY: string;
  HTTP_PROXY?: string;
  HTTPS_PROXY?: string;
};

type ProxyHttpModule = typeof http & { setGlobalProxyFromEnv?: (env: ProxyEnv) => (() => void) | undefined };

const proxyHttp: ProxyHttpModule = http;

export const outboundProxyUrlSchema = z.string().trim().max(2048).transform((value, ctx) => {
  if (!value) return '';
  const url = /^https?:\/\/[^/@?#\\\s]+\/?$/i.test(value) ? URL.parse(value) : null;
  if (url) return url.origin;
  ctx.addIssue({ code: 'custom', message: 'Enter an HTTP or HTTPS proxy URL without credentials or a path.' });
  return z.NEVER;
});

const bypassEntries = (env: NodeJS.ProcessEnv) => {
  const entries = readVariable(env, 'NO_PROXY').split(',').map((entry) => entry.trim()).filter((entry) => entry && entry !== BRACKETED_IPV6_LOOPBACK);
  if (entries.includes('*')) return ['*'];
  for (const host of LOOPBACK_HOSTS) {
    if (!entries.includes(host)) entries.push(host);
  }
  return entries;
};

const bypassList = (env: NodeJS.ProcessEnv) => bypassEntries(env).join(',');

const bypassesProxy = (hostname: string, entries: readonly string[]) => {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return entries.some((entry) => {
    if (entry === '*') return true;
    const bare = entry.replace(/^\[|\]$/g, '').replace(/:\d+$/, '').replace(/^\./, '').toLowerCase();
    return Boolean(bare) && (host === bare || host.endsWith(`.${bare}`));
  });
};

export const resolveOutboundProxyEnv = (env: NodeJS.ProcessEnv) => {
  const httpProxy = readVariable(env, 'HTTP_PROXY');
  const httpsProxy = readVariable(env, 'HTTPS_PROXY');
  if (!httpProxy && !httpsProxy) return null;
  const proxyEnv: ProxyEnv = { NO_PROXY: bypassList(env) };
  if (httpProxy) proxyEnv.HTTP_PROXY = httpProxy;
  if (httpsProxy) proxyEnv.HTTPS_PROXY = httpsProxy;
  return proxyEnv;
};

export const isProxiedByEnv = (target: URL, env = process.env) => {
  const proxyEnv = resolveOutboundProxyEnv(env);
  const proxy = target.protocol === 'https:' ? proxyEnv?.HTTPS_PROXY ?? proxyEnv?.HTTP_PROXY : proxyEnv?.HTTP_PROXY;
  return Boolean(proxy) && !bypassesProxy(target.hostname, bypassEntries(env));
};

export const applyOutboundProxyFromEnv = ({ env = process.env, httpModule = http }: {
  env?: NodeJS.ProcessEnv;
  httpModule?: ProxyHttpModule;
} = {}) => {
  const proxyEnv = resolveOutboundProxyEnv(env);
  if (!proxyEnv) return false;
  env.NO_PROXY = proxyEnv.NO_PROXY;
  env.no_proxy = proxyEnv.NO_PROXY;
  try {
    httpModule.setGlobalProxyFromEnv?.({ ...proxyEnv, NO_PROXY: nodeNoProxy(proxyEnv.NO_PROXY) });
  } catch {
    console.warn('Could not apply the proxy from HTTP_PROXY/HTTPS_PROXY.');
    return false;
  }
  return true;
};

export const withOutboundProxyFromEnv = async <T>(run: () => Promise<T>) => {
  const proxyEnv = resolveOutboundProxyEnv(process.env);
  let restore: (() => void) | undefined;
  try {
    restore = proxyEnv ? proxyHttp.setGlobalProxyFromEnv?.({ ...proxyEnv, NO_PROXY: nodeNoProxy(proxyEnv.NO_PROXY) }) : undefined;
  } catch {
    console.warn('Could not apply the proxy from HTTP_PROXY/HTTPS_PROXY.');
  }
  try {
    return await run();
  } finally {
    restore?.();
  }
};

let configuredUrl = '';

export const supportsOutboundProxySetting = () => Boolean(process.versions.bun) || supportsNodeDispatcher();

export const setOutboundProxyUrl = (url: string | undefined) => {
  if (url && !supportsOutboundProxySetting()) {
    console.warn('This server runtime cannot apply the saved outbound proxy. The launch proxy is unchanged.');
    return;
  }
  configuredUrl = url ?? '';
};

export const configuredOutboundProxy = () => configuredUrl && !isEnterpriseMode() ? configuredUrl : undefined;

const UNDICI_GLOBAL_DISPATCHERS = [Symbol.for('undici.globalDispatcher.2'), Symbol.for('undici.globalDispatcher.1')];

interface ScopedDispatcher {
  dispatch: (...args: never[]) => boolean;
  close: () => Promise<void>;
}

interface ScopedDispatcherEntry {
  key: string;
  dispatcher: ScopedDispatcher;
  active: number;
  retired: boolean;
}

let scopedDispatcher: ScopedDispatcherEntry | null = null;

const closeWhenIdle = (entry: ScopedDispatcherEntry) => {
  if (entry.retired && entry.active === 0) void entry.dispatcher.close().catch(() => {});
};

const isDispatcher = (value: unknown): value is ScopedDispatcher => typeof value === 'object' && value !== null
  && 'dispatch' in value && typeof value.dispatch === 'function' && 'close' in value && typeof value.close === 'function';

const readGlobalDispatcher = (): ScopedDispatcher | undefined => {
  for (const key of UNDICI_GLOBAL_DISPATCHERS) {
    const value: unknown = Object.getOwnPropertyDescriptor(globalThis, key)?.value;
    if (isDispatcher(value)) return value;
  }
  return undefined;
};

const createScopedDispatcher = (proxyEnv: ProxyEnv) => {
  const before = readGlobalDispatcher();
  const restore = proxyHttp.setGlobalProxyFromEnv?.(proxyEnv);
  let dispatcher: ScopedDispatcher | undefined;
  try {
    dispatcher = readGlobalDispatcher();
  } finally {
    restore?.();
  }
  if (!restore || readGlobalDispatcher() !== before || dispatcher === before || !dispatcher) {
    throw new Error('This server runtime cannot route a request through the saved outbound proxy.');
  }
  return dispatcher;
};

const dispatcherFor = (proxy: string) => {
  const noProxy = bypassList({ NO_PROXY: readVariable(process.env, 'NO_PROXY') });
  const key = `${proxy}\n${noProxy}`;
  if (scopedDispatcher?.key === key) return scopedDispatcher;
  const dispatcher = createScopedDispatcher({ HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY: nodeNoProxy(noProxy) });
  const previous = scopedDispatcher;
  const entry: ScopedDispatcherEntry = { key, dispatcher, active: 0, retired: false };
  scopedDispatcher = entry;
  if (previous) {
    previous.retired = true;
    closeWhenIdle(previous);
  }
  return entry;
};

let nodeDispatcherProbe: { api: ProxyHttpModule['setGlobalProxyFromEnv']; supported: boolean } | null = null;

const supportsNodeDispatcher = () => {
  const api = proxyHttp.setGlobalProxyFromEnv;
  if (nodeDispatcherProbe && nodeDispatcherProbe.api === api) return nodeDispatcherProbe.supported;
  let supported = false;
  try {
    void createScopedDispatcher({ HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '' }).close().catch(() => {});
    supported = true;
  } catch {
    supported = false;
  }
  nodeDispatcherProbe = { api, supported };
  return supported;
};

export const fetchWithOutboundProxy: typeof fetch = async (input, init) => {
  const proxy = configuredOutboundProxy();
  if (!proxy) return fetch(input, init);
  const url = !isString(input) && 'url' in input ? input.url : input.toString();
  const hostname = URL.parse(url)?.hostname;
  if (hostname && bypassesProxy(hostname, bypassEntries(process.env))) return fetch(input, init);
  if (process.versions.bun) {
    const options: NonNullable<typeof init> & { proxy: string } = { ...init, proxy };
    return fetch(input, options);
  }
  const entry = dispatcherFor(proxy);
  entry.active += 1;
  try {
    return await fetch(input, Object.assign({}, init, { dispatcher: entry.dispatcher }));
  } finally {
    entry.active -= 1;
    closeWhenIdle(entry);
  }
};
