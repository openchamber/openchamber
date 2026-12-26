import { z } from 'zod';
import { isDesktopShell } from '@/lib/desktop';
import { getRuntimeBearerTokenSync, getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { isRelayModeActive } from '@/lib/relay/runtime-tunnel';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { desktopHostsGet, desktopHostsSet, getDesktopHostApiUrl, normalizeHostUrl, readServerId, type DesktopHost } from '@/lib/desktopHosts';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { runtimeIdentityMatches, type RuntimeIdentity } from './sessionAuthGateState';

const HEALTH_TIMEOUT_MS = 5_000;
const CLIENT_TOKEN_RENEWED_EVENT = 'openchamber:client-token-renewed';

const renewedClientTokenSchema = z.object({
  apiBaseUrl: z.string(),
  clientToken: z.string().trim().min(1),
  owner: z.string().optional(),
  isShared: z.boolean().default(false),
});

const serverOrigin = (url: string): string | null => {
  const normalized = normalizeHostUrl(url);
  return normalized ? new URL(normalized).origin : null;
};

const sameServer = (left: string, right: string): boolean => {
  const origin = serverOrigin(left);
  return origin !== null && origin === serverOrigin(right);
};

const sameAddress = (left: string, right: string): boolean => {
  const [a, b] = [normalizeHostUrl(left), normalizeHostUrl(right)].map((url) => (url ? new URL(url) : null));
  return Boolean(a && b) && a?.origin === b?.origin && a?.pathname.replace(/\/+$/, '') === b?.pathname.replace(/\/+$/, '');
};

const namesSavedMachine = (runtimeKey: string): boolean => runtimeKey.startsWith('host:') && runtimeKey !== 'host:__env';

export const captureRuntimeIdentity = (): RuntimeIdentity => ({
  apiBaseUrl: getRuntimeApiBaseUrl(),
  runtimeKey: getRuntimeKey(),
});

export const isRuntimeIdentityActive = (identity: RuntimeIdentity): boolean => {
  return runtimeIdentityMatches(identity, captureRuntimeIdentity());
};

const persistDesktopClientToken = async (runtime: RuntimeIdentity, clientToken: string): Promise<boolean> => {
  if (!isDesktopShell() || !clientToken || !isRuntimeIdentityActive(runtime)) return false;
  const cfg = await desktopHostsGet().catch(() => null);
  if (!cfg || !isRuntimeIdentityActive(runtime)) return false;
  if (cfg.localOrigin && !isRelayModeActive() && sameServer(cfg.localOrigin, runtime.apiBaseUrl)) {
    await desktopHostsSet({
      hosts: cfg.hosts,
      defaultHostId: cfg.defaultHostId,
      initialHostChoiceCompleted: cfg.initialHostChoiceCompleted,
      localClientToken: clientToken,
      renewedClientTokenServer: runtime.apiBaseUrl,
      renewedClientToken: clientToken,
    }).catch(() => undefined);
    return isRuntimeIdentityActive(runtime);
  }
  const own = cfg.hosts.find((host) => `host:${host.id}` === runtime.runtimeKey);
  const atAddress = cfg.hosts.filter((host) => sameAddress(getDesktopHostApiUrl(host), runtime.apiBaseUrl));
  const refusedToken = getRuntimeBearerTokenSync();
  const isOnlyChoice = atAddress.length === 1 && !namesSavedMachine(runtime.runtimeKey);
  const isSignedIn = (host: DesktopHost) => {
    if (host === own) return true;
    if (!atAddress.includes(host)) return false;
    if (own) return Boolean(own.serverId) && host.serverId === own.serverId;
    return isOnlyChoice || (Boolean(refusedToken) && host.clientToken === refusedToken);
  };
  const signedInTo = own?.serverId
    ? await readServerId(() => runtimeFetch('/health', { cache: 'no-store', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) }))
    : undefined;
  let changed = false;
  const hosts = cfg.hosts.map((host) => {
    if (!isSignedIn(host)) {
      return host;
    }
    if (host.clientToken === clientToken) {
      return host;
    }
    changed = true;
    return { ...host, clientToken, serverId: signedInTo ?? host.serverId };
  });
  if (!changed) return true;
  if (!isRuntimeIdentityActive(runtime)) return false;
  await desktopHostsSet({
    hosts,
    defaultHostId: cfg.defaultHostId,
    initialHostChoiceCompleted: cfg.initialHostChoiceCompleted,
    renewedClientTokenServer: runtime.apiBaseUrl,
    renewedClientToken: clientToken,
  }).catch(() => undefined);
  return isRuntimeIdentityActive(runtime);
};

export const applyDesktopClientToken = async (
  clientToken: string,
  runtime: RuntimeIdentity,
  requestHeaders: Record<string, string>,
): Promise<boolean> => {
  if (!clientToken || !isRuntimeIdentityActive(runtime)) return false;
  if (!await persistDesktopClientToken(runtime, clientToken)) return false;
  if (!isRuntimeIdentityActive(runtime)) return false;
  switchRuntimeEndpoint({
    apiBaseUrl: runtime.apiBaseUrl,
    clientToken,
    requestHeaders: Object.keys(requestHeaders).length > 0 ? requestHeaders : null,
    runtimeKey: runtime.runtimeKey,
    keepRelay: true,
  });
  return true;
};

const belongsToThisWindow = ({ apiBaseUrl, owner, isShared }: z.infer<typeof renewedClientTokenSchema>): boolean => {
  const runtimeKey = getRuntimeKey();
  if (owner === runtimeKey) return true;
  if (owner && namesSavedMachine(runtimeKey)) return false;
  return !isShared && sameAddress(getRuntimeApiBaseUrl(), apiBaseUrl);
};

const adoptRenewedClientToken = (event: Event): void => {
  if (!(event instanceof CustomEvent)) return;
  const parsed = renewedClientTokenSchema.safeParse(event.detail);
  if (!parsed.success) return;
  if (isRelayModeActive()) return;
  const apiBaseUrl = getRuntimeApiBaseUrl();
  if (!sameServer(apiBaseUrl, parsed.data.apiBaseUrl) || !belongsToThisWindow(parsed.data)) return;
  if (parsed.data.clientToken === getRuntimeBearerTokenSync()) return;
  const requestHeaders = getRuntimeExtraHeadersSync();
  switchRuntimeEndpoint({
    apiBaseUrl,
    clientToken: parsed.data.clientToken,
    requestHeaders: Object.keys(requestHeaders).length > 0 ? requestHeaders : null,
    runtimeKey: getRuntimeKey(),
  });
};

let adoptionInstalled = false;

export const installRenewedClientTokenAdoption = (): void => {
  if (adoptionInstalled) return;
  adoptionInstalled = true;
  window.addEventListener(CLIENT_TOKEN_RENEWED_EVENT, adoptRenewedClientToken);
};
