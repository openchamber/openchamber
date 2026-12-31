import { BRACKETED_IPV6_LOOPBACK, resolveOutboundProxyEnv } from '../outbound-proxy.js';
import { stripUiPasswordEnv } from '../ui-auth/password-env.js';
import type { ProcessEnvironment } from '../environment/variables.js';

export type ManagedOpenCodeProxy =
  | { state: 'none' }
  | { state: 'env' }
  | { state: 'unsupported-node'; nodeVersion: string | null };

export type ManagedOpenCodeProxyLaunch = { env: Record<string, string>; proxy: ManagedOpenCodeProxy };

const versionParts = (version: string | null | undefined) => {
  const match = version?.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)/);
  return match ? [Number(match[1]), Number(match[2])] as const : null;
};

export const nodeHonorsProxyEnv = (version: string | null | undefined): boolean => {
  const parts = versionParts(version);
  if (!parts) return false;
  const [major, minor] = parts;
  if (major === 22) return minor >= 21;
  if (major === 24) return minor >= 5;
  return major >= 25;
};

const NODE_WRAPPERS = new Set(['bundled-server', 'node-shebang', 'node-launcher']);

export type ManagedOpenCodeRuntime = { wrapperType?: string | null | undefined; nodeVersion?: string | null | undefined };

export const managedOpenCodeProxyEnv = (env: NodeJS.ProcessEnv, runtime: ManagedOpenCodeRuntime): ManagedOpenCodeProxyLaunch => {
  const proxyEnv = resolveOutboundProxyEnv(env);
  if (!proxyEnv) return { env: {}, proxy: { state: 'none' } };
  const bypassesAll = proxyEnv.NO_PROXY === '*';
  const vars: ManagedOpenCodeProxyLaunch['env'] = { NO_PROXY: proxyEnv.NO_PROXY, no_proxy: proxyEnv.NO_PROXY };
  for (const [name, value] of [['HTTP_PROXY', proxyEnv.HTTP_PROXY], ['HTTPS_PROXY', proxyEnv.HTTPS_PROXY]] as const) {
    if (!value) continue;
    vars[name] = value;
    vars[name.toLowerCase()] = value;
  }
  const wrapper = runtime.wrapperType ?? null;
  if (!wrapper || !NODE_WRAPPERS.has(wrapper)) return { env: vars, proxy: { state: 'env' } };
  if (bypassesAll || wrapper !== 'bundled-server' || nodeHonorsProxyEnv(runtime.nodeVersion)) return { env: { ...vars, NODE_USE_ENV_PROXY: '1' }, proxy: { state: 'env' } };
  return { env: vars, proxy: { state: 'unsupported-node', nodeVersion: runtime.nodeVersion ?? null } };
};

const NODE_IPV6_LOOPBACK_PRELOAD = `--import=data:text/javascript,${encodeURIComponent(`
const key = Symbol.for('undici.globalDispatcher.1');
const Agent = globalThis[key]?.constructor;
if (Agent?.name === 'EnvHttpProxyAgent') globalThis[key] = new Agent({ noProxy: process.env.NO_PROXY + ',${BRACKETED_IPV6_LOOPBACK}' });
`.trim())}`;

const NODE_WRAPPERS_WITHOUT_OWN_DISPATCHER = new Set(['node-shebang', 'node-launcher']);

type SpawnLaunch = (ManagedOpenCodeRuntime & { args?: string[]; env?: ProcessEnvironment }) | null | undefined;

export const managedOpenCodeSpawnEnv = (processEnv: ProcessEnvironment | undefined, launch: SpawnLaunch) => {
  const base: ProcessEnvironment = { ...processEnv, ...launch?.env };
  stripUiPasswordEnv(base);
  const { env, proxy } = managedOpenCodeProxyEnv(base, { wrapperType: launch?.wrapperType, nodeVersion: launch?.nodeVersion });
  if (proxy.state === 'unsupported-node') {
    console.warn(`[OpenCode] HTTP_PROXY/HTTPS_PROXY is set, but OpenCode runs on Node ${proxy.nodeVersion ?? '(unknown version)'}, which cannot send requests through a proxy (Node 22.21+ or 24.5+ can). Model calls, web fetches and remote MCP servers will go direct.`);
  }
  const preload = env.NODE_USE_ENV_PROXY && env.NO_PROXY !== '*' && NODE_WRAPPERS_WITHOUT_OWN_DISPATCHER.has(launch?.wrapperType ?? '');
  return { env: { ...base, ...env }, args: [...(preload ? [NODE_IPV6_LOOPBACK_PRELOAD] : []), ...(launch?.args ?? [])], proxy };
};

export const MANAGED_PROXY_KEYS = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy', 'NODE_USE_ENV_PROXY'];

const PROXY_NAMES = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'];

export const dropOverriddenProxyVariables = (inherited: ProcessEnvironment, settings: Record<string, string | undefined>): ProcessEnvironment => {
  const next = { ...inherited };
  for (const name of PROXY_NAMES) {
    if (!(name in settings) && !(name.toLowerCase() in settings)) continue;
    delete next[name];
    delete next[name.toLowerCase()];
  }
  return next;
};

export const sameProxyValue = (left: string | undefined, right: string | undefined) => (left || undefined) === (right || undefined);

let activeProxy: ManagedOpenCodeProxy | null = null;

export const setActiveOpenCodeProxy = (proxy: ManagedOpenCodeProxy | null) => {
  activeProxy = proxy;
};

export const activeOpenCodeProxy = () => activeProxy;
