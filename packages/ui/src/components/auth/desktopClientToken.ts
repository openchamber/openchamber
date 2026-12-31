import { z } from 'zod';
import { isDesktopShell } from '@/lib/desktop';
import { getRuntimeBearerTokenSync, getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { expectedRuntimeServer } from '@/lib/runtime-server-identity';
import { isRelayModeActive } from '@/lib/relay/runtime-tunnel';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { desktopHostsGet, desktopHostsSet, getDesktopHostApiUrl, normalizeHostUrl, redactSensitiveUrl, serverIdAt, serverIdOf, type DesktopHost } from '@/lib/desktopHosts';
import type { IssuedClientToken } from './sessionAuthRequests';
import { runtimeIdentityMatches, type RuntimeIdentity } from './sessionAuthGateState';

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

export type AnsweredByOtherMachine = { answering: string; expected: string };

type SavedClientToken = { otherMachine: AnsweredByOtherMachine } | { serverId?: string };

const persistDesktopClientToken = async (
  runtime: RuntimeIdentity, { token: clientToken, serverId }: IssuedClientToken, requestHeaders: Record<string, string>,
): Promise<SavedClientToken | null> => {
  if (!isDesktopShell() || !clientToken || !isRuntimeIdentityActive(runtime)) return null;
  const readAnsweringId = async () => (isRuntimeIdentityActive(runtime) ? serverIdAt(runtime.apiBaseUrl, requestHeaders) : undefined);
  const answeringId = isRelayModeActive() ? undefined : serverId ?? await readAnsweringId() ?? await readAnsweringId();
  const cfg = await desktopHostsGet().catch(() => null);
  if (!cfg || !isRuntimeIdentityActive(runtime)) return null;
  if (cfg.localOrigin && !isRelayModeActive() && sameServer(cfg.localOrigin, runtime.apiBaseUrl)) {
    await desktopHostsSet({
      hosts: cfg.hosts,
      defaultHostId: cfg.defaultHostId,
      initialHostChoiceCompleted: cfg.initialHostChoiceCompleted,
      localClientToken: clientToken,
      renewedClientTokenServer: runtime.apiBaseUrl,
      renewedClientToken: clientToken,
    }).catch(() => undefined);
    return isRuntimeIdentityActive(runtime) ? {} : null;
  }
  const own = cfg.hosts.find((host) => `host:${host.id}` === runtime.runtimeKey);
  const atAddress = cfg.hosts.filter((host) => sameAddress(getDesktopHostApiUrl(host), runtime.apiBaseUrl));
  const answering = answeringId ? cfg.hosts.filter((host) => serverIdOf(host) === answeringId) : [];
  const other = own && serverIdOf(own) !== answeringId
    ? answering.find((host) => Boolean(serverIdOf(own)) || atAddress.includes(host))
    : undefined;
  const refusedToken = getRuntimeBearerTokenSync();
  const isOnlyChoice = atAddress.length === 1 && !namesSavedMachine(runtime.runtimeKey);
  const isSignedIn = (host: DesktopHost) => {
    if (other) return answering.includes(host);
    if (host === own) return true;
    if (own) return atAddress.includes(host) && Boolean(own.serverId) && host.serverId === own.serverId;
    if (answering.length > 0) return answering.includes(host);
    if (!atAddress.includes(host) || serverIdOf(host)) return false;
    return isOnlyChoice || (Boolean(refusedToken) && host.clientToken === refusedToken);
  };
  const newServerId = own?.serverId && !other ? answeringId : undefined;
  const result: SavedClientToken = other && own
    ? { otherMachine: { answering: redactSensitiveUrl(other.label), expected: redactSensitiveUrl(own.label) } }
    : { serverId: expectedRuntimeServer() ? answeringId : undefined };
  let changed = false;
  const hosts = cfg.hosts.map((host) => {
    if (!isSignedIn(host)) {
      return host;
    }
    if (host.clientToken === clientToken) {
      return host;
    }
    changed = true;
    return { ...host, clientToken, serverId: newServerId ?? host.serverId };
  });
  if (!changed) return result;
  if (!isRuntimeIdentityActive(runtime)) return null;
  await desktopHostsSet({
    hosts,
    defaultHostId: cfg.defaultHostId,
    initialHostChoiceCompleted: cfg.initialHostChoiceCompleted,
    renewedClientTokenServer: runtime.apiBaseUrl,
    renewedClientToken: clientToken,
  }).catch(() => undefined);
  return isRuntimeIdentityActive(runtime) ? result : null;
};

export const applyDesktopClientToken = async (
  issued: IssuedClientToken,
  runtime: RuntimeIdentity,
  requestHeaders: Record<string, string>,
  onOtherMachine?: (machines: AnsweredByOtherMachine) => void,
): Promise<boolean> => {
  if (!issued.token || !isRuntimeIdentityActive(runtime)) return false;
  const saved = await persistDesktopClientToken(runtime, issued, requestHeaders);
  if (!saved || !isRuntimeIdentityActive(runtime)) return false;
  if ('otherMachine' in saved) {
    onOtherMachine?.(saved.otherMachine);
    return false;
  }
  switchRuntimeEndpoint({
    apiBaseUrl: runtime.apiBaseUrl,
    clientToken: issued.token,
    requestHeaders: Object.keys(requestHeaders).length > 0 ? requestHeaders : null,
    runtimeKey: runtime.runtimeKey,
    keepRelay: true,
    serverId: saved.serverId,
  });
  return true;
};

const belongsToThisWindow = ({ apiBaseUrl, owner, isShared }: z.infer<typeof renewedClientTokenSchema>): boolean => {
  const runtimeKey = getRuntimeKey();
  if (owner === runtimeKey) return true;
  if (owner && namesSavedMachine(runtimeKey)) return false;
  return !isShared && sameAddress(getRuntimeApiBaseUrl(), apiBaseUrl);
};

const renewedServerId = async (key: string): Promise<string | undefined> => {
  const current = expectedRuntimeServer()?.serverId;
  const config = await desktopHostsGet().catch(() => null);
  const own = config?.hosts.find((host) => `host:${host.id}` === key);
  return own ? serverIdOf(own) : current;
};

const adoptRenewedClientToken = async (event: Event): Promise<void> => {
  if (!(event instanceof CustomEvent)) return;
  const parsed = renewedClientTokenSchema.safeParse(event.detail);
  if (!parsed.success) return;
  if (isRelayModeActive()) return;
  const apiBaseUrl = getRuntimeApiBaseUrl();
  if (!sameServer(apiBaseUrl, parsed.data.apiBaseUrl) || !belongsToThisWindow(parsed.data)) return;
  if (parsed.data.clientToken === getRuntimeBearerTokenSync()) return;
  let serverId: string | undefined;
  if (expectedRuntimeServer()) {
    const runtime = captureRuntimeIdentity();
    serverId = await renewedServerId(runtime.runtimeKey);
    if (!isRuntimeIdentityActive(runtime)) return;
  }
  const requestHeaders = getRuntimeExtraHeadersSync();
  switchRuntimeEndpoint({
    apiBaseUrl,
    clientToken: parsed.data.clientToken,
    requestHeaders: Object.keys(requestHeaders).length > 0 ? requestHeaders : null,
    runtimeKey: getRuntimeKey(),
    serverId,
  });
};

let adoptionInstalled = false;

export const installRenewedClientTokenAdoption = (): void => {
  if (adoptionInstalled) return;
  adoptionInstalled = true;
  window.addEventListener(CLIENT_TOKEN_RENEWED_EVENT, (event) => void adoptRenewedClientToken(event));
};
