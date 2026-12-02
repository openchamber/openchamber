import { resolveOutboundProxyEnv } from '../outbound-proxy.js';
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

export const managedOpenCodeProxyEnv = (
  env: NodeJS.ProcessEnv,
  runtime: { usesNode: boolean; nodeVersion: string | null },
): ManagedOpenCodeProxyLaunch => {
  const proxyEnv = resolveOutboundProxyEnv(env);
  if (!proxyEnv) return { env: {}, proxy: { state: 'none' } };
  const bypass = { NO_PROXY: proxyEnv.NO_PROXY, no_proxy: proxyEnv.NO_PROXY };
  if (!runtime.usesNode) return { env: bypass, proxy: { state: 'env' } };
  if (nodeHonorsProxyEnv(runtime.nodeVersion)) return { env: { ...bypass, NODE_USE_ENV_PROXY: '1' }, proxy: { state: 'env' } };
  return { env: bypass, proxy: { state: 'unsupported-node', nodeVersion: runtime.nodeVersion } };
};

type SpawnLaunch = { env?: ProcessEnvironment; wrapperType?: string | null; nodeVersion?: string | null } | null | undefined;

export const managedOpenCodeSpawnEnv = (processEnv: ProcessEnvironment | undefined, launch: SpawnLaunch) => {
  const base: ProcessEnvironment = { ...processEnv, ...launch?.env };
  const { env, proxy } = managedOpenCodeProxyEnv(base, { usesNode: launch?.wrapperType === 'bundled-server', nodeVersion: launch?.nodeVersion ?? null });
  if (proxy.state === 'unsupported-node') {
    console.warn(`[OpenCode] HTTP_PROXY/HTTPS_PROXY is set, but OpenCode runs on Node ${proxy.nodeVersion ?? '(unknown version)'}, which cannot send requests through a proxy (Node 22.21+ or 24.5+ can). Model calls, web fetches and remote MCP servers will go direct.`);
  }
  return { env: { ...base, ...env }, proxy };
};
