import { z } from 'zod';
import { hasDesktopInvoke, invokeDesktop } from '@/lib/desktop';
import { createRelayTunnelClient, isRelayLimitReached } from '@/lib/relay/tunnel-client';
import { parsePairingConnectionPayload, type PairingEndpointCandidate } from '@/lib/connectionPayload';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';

type DesktopInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const isReservedRequestHeaderName = (name: string): boolean => name.trim().toLowerCase() === 'authorization';

const sanitizeRequestHeaders = (headers: unknown): Record<string, string> | undefined => {
  if (!isRecord(headers)) return undefined;
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const name = key.trim();
    const headerValue = typeof value === 'string' ? value.trim() : '';
    if (!name || !headerValue || /[\r\n:]/.test(name) || /[\r\n]/.test(headerValue)) continue;
    if (isReservedRequestHeaderName(name)) continue;
    next[name] = headerValue;
  }
  return Object.keys(next).length > 0 ? next : undefined;
};

export type DesktopHostRelay = {
  relayUrl: string;
  serverId: string;
  hostEncPubJwk: JsonWebKey;
};

export type DesktopHost = {
  id: string;
  label: string;
  url: string;
  apiUrl?: string;
  clientToken?: string;
  requestHeaders?: Record<string, string>;
  relay?: DesktopHostRelay;
  sshForwarded?: boolean;
  nodeId?: string;
  serverId?: string;
};

export const relayHostDisplayUrl = (serverId: string): string => `relay://${serverId}`;

const parseHostRelay = (value: unknown): DesktopHostRelay | null => {
  if (!isRecord(value)) return null;
  const relayUrl = readString(value, 'relayUrl') || readString(value, 'relay_url');
  const serverId = readString(value, 'serverId') || readString(value, 'server_id');
  const jwk = value.hostEncPubJwk ?? value.host_enc_pub_jwk;
  if (!relayUrl || !serverId || !isRecord(jwk)) return null;
  return { relayUrl, serverId, hostEncPubJwk: jwk as JsonWebKey };
};

type DesktopHostsConfig = {
  hosts: DesktopHost[];
  defaultHostId: string | null;
  initialHostChoiceCompleted: boolean;
  localOrigin?: string | null;
};

type DesktopHostsConfigInput = {
  hosts: DesktopHost[];
  defaultHostId: string | null;
  initialHostChoiceCompleted?: boolean;
  localClientToken?: string | null;
  renewedClientTokenServer?: string;
};

const desktopPlatformName = (): string | undefined => {
  if (typeof navigator === 'undefined') return undefined;
  const ua = navigator.userAgent;
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux/i.test(ua)) return 'linux';
  return undefined;
};

const PAIRING_REDEEM_TIMEOUT_MS = 15_000;

export const importDesktopHostPairing = async (
  link: string,
  hosts: DesktopHost[],
): Promise<{ hosts: DesktopHost[]; hostId: string }> => {
  const payload = parsePairingConnectionPayload(link);
  if (!payload) throw new Error('invalid-connect-link');

  const installId = await desktopInstallIdGet().catch(() => '');
  const redeemInit: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      pairingId: payload.pairingId,
      secret: payload.secret,
      clientLabel: payload.label || 'OpenChamber Desktop',
      clientKind: 'desktop',
      deviceName: 'OpenChamber Desktop',
      devicePlatform: desktopPlatformName(),
      ...(installId ? { dedupeKey: `desktop:${installId}` } : {}),
    }),
  };
  const readToken = async (response: Response): Promise<string | null> => {
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as { clientToken?: unknown } | null;
    const token = typeof body?.clientToken === 'string' ? body.clientToken.trim() : '';
    return token || null;
  };

  let redeemed: { directUrl?: string; relay?: DesktopHostRelay; token: string } | null = null;
  const candidates = [...payload.candidates].sort(
    (a, b) => (a.type === 'relay' ? 1 : 0) - (b.type === 'relay' ? 1 : 0),
  );
  for (const candidate of candidates) {
    if (candidate.type === 'relay') {
      const tunnel = createRelayTunnelClient({
        relayUrl: candidate.relayUrl,
        serverId: candidate.serverId,
        hostEncPubJwk: candidate.hostEncPubJwk,
        ...(candidate.grant ? { grant: candidate.grant } : {}),
      });
      try {
        const token = await readToken(await tunnel.fetch('/api/client-auth/pairing/redeem', { ...redeemInit, signal: AbortSignal.timeout(PAIRING_REDEEM_TIMEOUT_MS) }));
        if (token) {
          redeemed = {
            relay: { relayUrl: candidate.relayUrl, serverId: candidate.serverId, hostEncPubJwk: candidate.hostEncPubJwk },
            token,
          };
          break;
        }
      } catch {
        // Try the next advertised transport.
      } finally {
        tunnel.close();
      }
      continue;
    }
    const directUrl = normalizeHostUrl(candidate.url);
    if (!directUrl) continue;
    try {
      const token = await readToken(await fetchBypassingRuntimeBridge(`${directUrl}/api/client-auth/pairing/redeem`, { ...redeemInit, signal: AbortSignal.timeout(PAIRING_REDEEM_TIMEOUT_MS) }));
      if (token) {
        redeemed = { directUrl, token };
        break;
      }
    } catch {
      // Try the next advertised transport.
    }
  }
  if (!redeemed) throw new Error('pairing-redeem-failed');

  const relayCandidate = payload.candidates.find(
    (candidate): candidate is Extract<PairingEndpointCandidate, { type: 'relay' }> => candidate.type === 'relay',
  );
  const relay = redeemed.relay || (relayCandidate
    ? { relayUrl: relayCandidate.relayUrl, serverId: relayCandidate.serverId, hostEncPubJwk: relayCandidate.hostEncPubJwk }
    : undefined);
  const firstDirectUrl = payload.candidates
    .filter((candidate): candidate is Extract<PairingEndpointCandidate, { type: 'lan' | 'tunnel' }> => candidate.type !== 'relay')
    .map((candidate) => normalizeHostUrl(candidate.url))
    .find((value): value is string => Boolean(value));
  const directUrl = redeemed.directUrl || firstDirectUrl;
  const url = directUrl || (relay ? relayHostDisplayUrl(relay.serverId) : null);
  if (!url) throw new Error('pairing-missing-transport');

  const existing = hosts.find((host) => (
    relay ? host.relay?.serverId === relay.serverId : (!host.relay && normalizeHostUrl(host.apiUrl || host.url) === url)
  ));
  const hostId = existing?.id || (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `host-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const nextHost: DesktopHost = {
    ...(existing || {}),
    id: hostId,
    label: payload.label || existing?.label || redactSensitiveUrl(url),
    url,
    apiUrl: directUrl,
    clientToken: redeemed.token,
    ...(relay ? { relay } : {}),
  };
  return {
    hostId,
    hosts: existing
      ? hosts.map((host) => host.id === hostId ? nextHost : host)
      : [nextHost, ...hosts],
  };
};

export type HostProbeResult = {
  status: 'ok' | 'auth' | 'update-recommended' | 'incompatible' | 'wrong-service' | 'unreachable' | 'relay-limit';
  latencyMs: number;
};

type DesktopHostUrlResolution = {
  persistedUrl: string;
  redeemUrl: string | null;
  kind: 'normal-host' | 'tunnel-connect-link';
};

const SENSITIVE_QUERY_KEY = /^(t|.*(?:token|auth|secret|api).*)$/i;

export const normalizeHostUrl = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return trimmed.split('#')[0] || null;
  } catch {
    return null;
  }
};

export const resolveDesktopHostUrl = (raw: string): DesktopHostUrlResolution | null => {
  const normalized = normalizeHostUrl(raw);
  if (!normalized) return null;

  try {
    const url = new URL(normalized);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    if (pathname === '/connect' && url.searchParams.has('t')) {
      return {
        persistedUrl: url.origin,
        redeemUrl: url.toString(),
        kind: 'tunnel-connect-link',
      };
    }
  } catch {
    return null;
  }

  return {
    persistedUrl: normalized,
    redeemUrl: null,
    kind: 'normal-host',
  };
};

export const redactSensitiveUrl = (raw: string): string => {
  const normalized = normalizeHostUrl(raw);
  if (!normalized) {
    return raw;
  }

  try {
    const url = new URL(normalized);
    if (url.username || url.password) {
      url.username = '';
      url.password = '';
    }

    const keys = Array.from(new Set(Array.from(url.searchParams.keys())));
    for (const key of keys) {
      if (SENSITIVE_QUERY_KEY.test(key)) {
        url.searchParams.set(key, '[REDACTED]');
      }
    }
    return url.toString();
  } catch {
    return normalized;
  }
};

export const locationMatchesHost = (locationHref: string, hostUrl: string): boolean => {
  const normalizedCurrent = normalizeHostUrl(locationHref);
  const normalizedHost = normalizeHostUrl(hostUrl);
  if (!normalizedCurrent || !normalizedHost) {
    return false;
  }

  try {
    const current = new URL(normalizedCurrent);
    const host = new URL(normalizedHost);
    if (current.origin !== host.origin) {
      return false;
    }

    if (host.search && current.search !== host.search) {
      return false;
    }

    const hostPath = host.pathname.length > 1 ? host.pathname.replace(/\/+$/, '') : host.pathname;
    const currentPath = current.pathname.length > 1 ? current.pathname.replace(/\/+$/, '') : current.pathname;
    if (hostPath === '/') {
      return true;
    }
    return currentPath === hostPath || currentPath.startsWith(`${hostPath}/`);
  } catch {
    return false;
  }
};

const readString = (obj: Record<string, unknown>, key: string): string | null => {
  const val = obj[key];
  return typeof val === 'string' ? val : null;
};

const readNumber = (obj: Record<string, unknown>, key: string): number | null => {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
};

const parseHost = (value: unknown): DesktopHost | null => {
  if (!isRecord(value)) return null;
  const id = readString(value, 'id');
  const label = readString(value, 'label');
  const url = readString(value, 'url');
  const apiUrl = readString(value, 'apiUrl') || readString(value, 'api_url');
  const clientToken = readString(value, 'clientToken') || readString(value, 'client_token');
  const nodeId = readString(value, 'nodeId');
  const serverId = readString(value, 'serverId');
  const requestHeaders = sanitizeRequestHeaders(value.requestHeaders);
  const relay = parseHostRelay(value.relay);
  if (!id || !label || !url) return null;
  const host: DesktopHost = {
    id,
    label,
    url,
    ...(apiUrl ? { apiUrl } : {}),
    ...(clientToken ? { clientToken } : {}),
    ...(requestHeaders ? { requestHeaders } : {}),
    ...(relay ? { relay } : {}),
  };
  if (value.sshForwarded === true) host.sshForwarded = true;
  if (nodeId) host.nodeId = nodeId;
  if (serverId) host.serverId = serverId;
  return host;
};

export const getDesktopHostApiUrl = (host: DesktopHost): string => {
  return normalizeHostUrl(host.apiUrl || host.url) || host.apiUrl || host.url;
};

const getInvoke = (): DesktopInvoke | null => {
  if (!hasDesktopInvoke()) return null;
  return (command, args) => invokeDesktop(command, args) as Promise<unknown>;
};

export const desktopHostsGet = async (): Promise<DesktopHostsConfig> => {
  const invoke = getInvoke();
  if (!invoke) {
    return { hosts: [], defaultHostId: 'local', initialHostChoiceCompleted: false };
  }

  const raw = await invoke('desktop_hosts_get');
  if (!isRecord(raw)) {
    return { hosts: [], defaultHostId: null, initialHostChoiceCompleted: false };
  }

  const hostsRaw = raw.hosts;
  const hosts = Array.isArray(hostsRaw)
    ? hostsRaw.map(parseHost).filter((h): h is DesktopHost => Boolean(h))
    : [];

  const defaultHostId =
    readString(raw, 'defaultHostId') ||
    readString(raw, 'default_host_id') ||
    readString(raw, 'defaultHostID');

  const initialHostChoiceCompleted =
    raw.initialHostChoiceCompleted === true || raw.initial_host_choice_completed === true;
  const localOrigin = readString(raw, 'localOrigin') || readString(raw, 'local_origin');

  return { hosts, defaultHostId, initialHostChoiceCompleted, localOrigin };
};

export const desktopHostsSet = async (config: DesktopHostsConfigInput): Promise<void> => {
  const invoke = getInvoke();
  if (!invoke) return;
  const input: Record<string, unknown> = {
    hosts: config.hosts,
    defaultHostId: config.defaultHostId,
    initialHostChoiceCompleted: config.initialHostChoiceCompleted,
  };
  if (config.localClientToken !== undefined) {
    input.localClientToken = config.localClientToken;
  }
  if (config.renewedClientTokenServer) {
    input.renewedClientTokenServer = config.renewedClientTokenServer;
  }
  await invoke('desktop_hosts_set', {
    input,
  });
};

export const desktopHostsPatch = async ({ upsert = [], remove = [], defaultHostId }: { upsert?: DesktopHost[]; remove?: string[]; defaultHostId?: string | null }): Promise<DesktopHostsConfig> => {
  const current = await desktopHostsGet();
  const changed = new Map(upsert.map((host) => [host.id, host]));
  const added = upsert.filter((host) => !current.hosts.some((entry) => entry.id === host.id));
  const hosts = [...added, ...current.hosts.filter((host) => !remove.includes(host.id)).map((host) => changed.get(host.id) ?? host)];
  const next = { ...current, hosts, defaultHostId: defaultHostId === undefined ? current.defaultHostId : defaultHostId, initialHostChoiceCompleted: true };
  await desktopHostsSet(next);
  return next;
};

export const desktopLocalClientTokenGet = async (): Promise<string> => {
  const invoke = getInvoke();
  if (!invoke) return '';
  const raw = await invoke('desktop_local_client_token_get').catch(() => null);
  return typeof raw === 'string' ? raw.trim() : '';
};

export const desktopSwitchToLocal = async (): Promise<boolean> => {
  const invoke = getInvoke();
  if (!invoke) return false;
  return (await invoke('desktop_switch_to_local').catch(() => false)) === true;
};

export const desktopInstallIdGet = async (): Promise<string> => {
  const invoke = getInvoke();
  if (!invoke) return '';
  const raw = await invoke('desktop_install_id_get').catch(() => null);
  return typeof raw === 'string' ? raw.trim() : '';
};

const RELAY_PROBE_TIMEOUT_MS = 8_000;
const RELAY_PROBE_DEADLINE_MS = 15_000;
const RELAY_PROBE_RETRY_DELAY_MS = 400;

const fetchRelayProbe = async (
  tunnel: ReturnType<typeof createRelayTunnelClient>,
  path: string,
  timeoutMs: number,
  init?: RequestInit,
): Promise<Response> => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await tunnel.fetch(path, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
};

const fetchRelayProbeUntilDeadline = async (
  tunnel: ReturnType<typeof createRelayTunnelClient>,
  path: string,
  deadline: number,
  init?: RequestInit,
): Promise<Response> => {
  for (;;) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new Error('relay probe deadline exceeded');
    try {
      return await fetchRelayProbe(tunnel, path, Math.min(RELAY_PROBE_TIMEOUT_MS, remainingMs), init);
    } catch (error) {
      if (tunnel.getStatus().state === 'error') throw error;
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, RELAY_PROBE_RETRY_DELAY_MS));
    }
  }
};

export const probeRelayDesktopHost = async (
  relay: DesktopHostRelay,
  options?: { keepTunnel?: boolean; clientToken?: string | null; requestHeaders?: Record<string, string> | null },
): Promise<HostProbeResult & { tunnel?: ReturnType<typeof createRelayTunnelClient> }> => {
  const tunnel = createRelayTunnelClient({
    relayUrl: relay.relayUrl,
    serverId: relay.serverId,
    hostEncPubJwk: relay.hostEncPubJwk,
  });
  const deadline = Date.now() + RELAY_PROBE_DEADLINE_MS;
  let keep = false;
  try {
    const response = await fetchRelayProbeUntilDeadline(tunnel, '/health', deadline);
    if (!response.ok) return { status: 'unreachable', latencyMs: 0 };
    const startedAt = Date.now();
    const headers = new Headers({ Accept: 'application/json' });
    for (const [name, value] of Object.entries(options?.requestHeaders || {})) {
      if (name.toLowerCase() !== 'authorization') headers.set(name, value);
    }
    const clientToken = options?.clientToken?.trim();
    if (clientToken) headers.set('Authorization', `Bearer ${clientToken}`);
    const sessionResponse = await fetchRelayProbeUntilDeadline(tunnel, '/auth/session', deadline, { headers });
    if (sessionResponse.status === 401 || sessionResponse.status === 403) {
      return { status: 'auth', latencyMs: Math.max(0, Date.now() - startedAt) };
    }
    if (!sessionResponse.ok) return { status: 'unreachable', latencyMs: 0 };
    keep = options?.keepTunnel === true;
    return { status: 'ok', latencyMs: Math.max(0, Date.now() - startedAt), ...(keep ? { tunnel } : {}) };
  } catch {
    return { status: isRelayLimitReached(tunnel.getStatus()) ? 'relay-limit' : 'unreachable', latencyMs: 0 };
  } finally {
    if (!keep) tunnel.close();
  }
};

export const desktopHostProbe = async (url: string, options?: { clientToken?: string | null; requestHeaders?: Record<string, string> | null; expectedServerId?: string | null }): Promise<HostProbeResult> => {
  const invoke = getInvoke();
  if (!invoke) {
    return { status: 'unreachable', latencyMs: 0 };
  }

  const raw = await invoke('desktop_host_probe', { url, clientToken: options?.clientToken || undefined, requestHeaders: options?.requestHeaders || undefined, expectedServerId: options?.expectedServerId || undefined });
  if (!isRecord(raw)) {
    return { status: 'unreachable', latencyMs: 0 };
  }

  const rawStatus = raw.status;
  const status: HostProbeResult['status'] =
    rawStatus === 'ok' || rawStatus === 'auth' || rawStatus === 'update-recommended' || rawStatus === 'incompatible' || rawStatus === 'wrong-service' || rawStatus === 'unreachable'
      ? rawStatus
      : 'unreachable';

  const latencyMs = readNumber(raw, 'latencyMs') ?? readNumber(raw, 'latency_ms') ?? 0;
  return { status, latencyMs };
};

const remoteHostUpdateResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('started') }),
  z.object({ status: z.literal('auth') }),
  z.object({ status: z.literal('failed'), error: z.string().nullable() }),
]);

type RemoteHostUpdateResult = z.infer<typeof remoteHostUpdateResult>;

export const desktopHostUpdateServer = async (hostId: string): Promise<RemoteHostUpdateResult> => {
  const invoke = getInvoke();
  if (!invoke) return { status: 'failed', error: null };
  const raw = await invoke('desktop_host_update_server', { hostId }).catch(() => null);
  const parsed = remoteHostUpdateResult.safeParse(raw);
  return parsed.success ? parsed.data : { status: 'failed', error: null };
};

const REMOTE_HOST_UPDATE_WAIT_MS = 10 * 60 * 1000;
const REMOTE_HOST_UPDATE_POLL_MS = 3_000;

export const waitForDesktopHostUpdated = async (
  hostId: string,
  {
    maxWaitMs = REMOTE_HOST_UPDATE_WAIT_MS,
    intervalMs = REMOTE_HOST_UPDATE_POLL_MS,
    readHosts = desktopHostsGet,
    probe = desktopHostProbe,
  }: {
    maxWaitMs?: number;
    intervalMs?: number;
    readHosts?: typeof desktopHostsGet;
    probe?: typeof desktopHostProbe;
  } = {},
): Promise<'updated' | 'timeout'> => {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, Math.max(0, deadline - Date.now()))));
    const host = (await readHosts()).hosts.find((entry) => entry.id === hostId);
    if (!host) return 'timeout';
    const result = await probe(getDesktopHostApiUrl(host), { clientToken: host.clientToken, requestHeaders: host.requestHeaders });
    if (result.status === 'ok' || result.status === 'update-recommended' || result.status === 'auth') return 'updated';
  }
  return 'timeout';
};

export const desktopOpenNewWindowAtUrl = async (url: string, options?: { clientToken?: string | null; requestHeaders?: Record<string, string> | null }): Promise<void> => {
  const invoke = getInvoke();
  if (!invoke) return;
  await invoke('desktop_new_window_at_url', { url, clientToken: options?.clientToken || undefined, requestHeaders: options?.requestHeaders || undefined });
};

export const desktopOpenNewWindowForHost = async (hostId: string): Promise<void> => {
  const invoke = getInvoke();
  if (!invoke) return;
  await invoke('desktop_new_window_for_host', { hostId });
};
