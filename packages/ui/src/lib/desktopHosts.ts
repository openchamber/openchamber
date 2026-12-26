import { z } from 'zod';
import type { ConnectProof } from '@openchamber/account-core';
import { machineRefusalOf, type AccountMachine, type MachineGrant, type MachineRefusal } from '@/lib/account/machines';
import { hasDesktopInvoke, invokeDesktop } from '@/lib/desktop';
import { forgetRelayResponses } from '@/lib/relay/response-store';
import { createRelayTunnelClient, isRelayLimitReached } from '@/lib/relay/tunnel-client';
import { linkedServerId, parsePairingConnectionPayload, type PairingConnectionPayload, type PairingEndpointCandidate } from '@/lib/connectionPayload';
import { readPairingResponse } from '@/lib/pairingResponse';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';
import { isRecord } from '@/lib/utils';
import { generateUuid } from '@/lib/uuid';

type DesktopInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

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
  instanceId?: string;
  nodeId?: string;
  serverId?: string;
};

const relayHostDisplayUrl = (serverId: string): string => `relay://${serverId}`;

const parseHostRelay = (value: unknown): DesktopHostRelay | null => {
  if (!isRecord(value)) return null;
  const relayUrl = readString(value, 'relayUrl') || readString(value, 'relay_url');
  const serverId = readString(value, 'serverId') || readString(value, 'server_id');
  const jwk = value.hostEncPubJwk ?? value.host_enc_pub_jwk;
  if (!relayUrl || !serverId || !isRecord(jwk)) return null;
  return { relayUrl, serverId, hostEncPubJwk: jwk as JsonWebKey };
};

const windowChoice = z.object({
  id: z.string().min(1), name: z.string(), serverId: z.string().min(1), addresses: z.array(z.string()),
});
export type WindowChoice = z.infer<typeof windowChoice>;

type DesktopHostsConfig = {
  unpairedWindows?: WindowChoice[];
  hosts: DesktopHost[];
  defaultHostId: string | null;
  initialHostChoiceCompleted: boolean;
  localOrigin?: string | null;
  remoteMachinesBlocked?: boolean;
};

type DesktopHostsConfigInput = {
  hosts: DesktopHost[];
  defaultHostId: string | null;
  initialHostChoiceCompleted?: boolean;
  localClientToken?: string | null;
  renewedClientTokenServer?: string;
  renewedClientToken?: string;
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

export type DesktopHostImport = { hosts: DesktopHost[]; hostId: string };

type DesktopRedeemCandidate =
  | { kind: 'direct'; url: string; requestHeaders?: Record<string, string>; serverId?: string }
  | { kind: 'relay'; relay: DesktopHostRelay; grant?: string };

type DesktopRedeemBody = {
  pairingId?: string;
  secret?: string;
  grant?: string;
  proof?: ConnectProof;
  clientLabel: string;
  clientKind: 'desktop';
  deviceName: string;
  devicePlatform?: string;
  dedupeKey?: string;
  usesRelay?: boolean;
};

type DesktopRedeemResult =
  | { status: 'ok'; directUrl?: string; relay?: DesktopHostRelay; token: string; serverId?: string }
  | { status: 'failed'; answeredStatuses: number[]; refusal: MachineRefusal | null };

const readRedeemed = async (response: Response, expectedServerId?: string) => {
  if (!response.ok) return null;
  const answer = await readPairingResponse(response, expectedServerId);
  return answer.kind === 'success' ? answer : null;
};

const readRefusal = async (response: Response): Promise<MachineRefusal | null> =>
  (response.status === 403 ? machineRefusalOf(await response.json().catch(() => null)) : null);

const healthServerIdSchema = z.object({ serverId: z.string().min(1) });

export const readServerId = async (request: () => Promise<Response>): Promise<string | undefined> => {
  try {
    const response = await request();
    return response.ok ? healthServerIdSchema.safeParse(await response.json()).data?.serverId : undefined;
  } catch {
    return undefined;
  }
};

const healthUrlOf = (address: string): string => {
  const url = new URL(address);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/health`;
  url.search = '';
  return url.toString();
};

export const serverIdAt = (directUrl: string, headers: Record<string, string> = {}, timeoutMs = PAIRING_REDEEM_TIMEOUT_MS) => readServerId(
  () => fetchBypassingRuntimeBridge(healthUrlOf(directUrl), { headers, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }),
);

const answersAs = async (directUrl: string, serverId: string): Promise<boolean> => await serverIdAt(directUrl) === serverId;

const redeemRequest = (body: DesktopRedeemBody, requestHeaders: Record<string, string> | undefined): RequestInit => {
  const headers = new Headers(requestHeaders);
  headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');
  const init: RequestInit = { method: 'POST', headers, body: JSON.stringify(body) };
  if (requestHeaders) init.redirect = 'error';
  return init;
};

const redeemDesktopHostToken = async (
  candidates: DesktopRedeemCandidate[],
  path: string,
  body: DesktopRedeemBody,
  expectedServerId: string | null = null,
  current: () => boolean = () => true,
): Promise<DesktopRedeemResult> => {
  const answeredStatuses: number[] = [];
  let refusal: MachineRefusal | null = null;
  for (const candidate of candidates) {
    if (!current()) break;
    if (candidate.kind === 'relay') {
      const tunnel = createRelayTunnelClient({ ...candidate.relay, grant: candidate.grant });
      try {
        const response = await tunnel.fetch(path, { ...redeemRequest(body, undefined), signal: AbortSignal.timeout(PAIRING_REDEEM_TIMEOUT_MS) });
        const redeemed = await readRedeemed(response);
        if (redeemed) return { status: 'ok', relay: candidate.relay, token: redeemed.token };
        answeredStatuses.push(response.status);
        refusal ??= await readRefusal(response);
      } catch {
        continue;
      } finally {
        tunnel.close();
      }
      continue;
    }
    const directUrl = normalizeHostUrl(candidate.url);
    if (!directUrl) continue;
    if (expectedServerId && !await answersAs(directUrl, expectedServerId)) continue;
    if (!current()) break;
    try {
      const init = redeemRequest(body, candidate.requestHeaders);
      if (expectedServerId) init.redirect = 'error';
      const response = await fetchBypassingRuntimeBridge(`${directUrl}${path}`, { ...init, signal: AbortSignal.timeout(PAIRING_REDEEM_TIMEOUT_MS) });
      const redeemed = await readRedeemed(response, expectedServerId ?? candidate.serverId);
      if (redeemed) return { status: 'ok', directUrl, token: redeemed.token, serverId: redeemed.serverId };
      answeredStatuses.push(response.status);
      refusal ??= await readRefusal(response);
    } catch {
      continue;
    }
  }
  return { status: 'failed', answeredStatuses, refusal };
};

const desktopRedeemDevice = async (clientLabel: string): Promise<DesktopRedeemBody> => {
  const installId = await desktopInstallIdGet().catch(() => '');
  return {
    clientLabel,
    clientKind: 'desktop',
    deviceName: 'OpenChamber Desktop',
    devicePlatform: desktopPlatformName(),
    dedupeKey: installId ? `desktop:${installId}` : undefined,
  };
};

export const desktopPairingRedeemRequest = async (payload: PairingConnectionPayload): Promise<RequestInit> => redeemRequest(
  { ...await desktopRedeemDevice(payload.label || 'OpenChamber Desktop'), pairingId: payload.pairingId, secret: payload.secret },
  payload.headers,
);

const sameAddress = (saved: string, url: string): boolean => {
  const address = comparableAddress(saved);
  return address !== null && address === comparableAddress(url);
};

export const upsertRedeemedHost = async (
  hosts: DesktopHost[],
  redeemed: { label?: string; directUrl?: string; relay?: DesktopHostRelay; token: string; serverId?: string; instanceId?: string; requestHeaders?: Record<string, string> },
): Promise<DesktopHostImport> => {
  const { relay, directUrl } = redeemed;
  const url = directUrl || (relay ? relayHostDisplayUrl(relay.serverId) : null);
  if (!url) throw new Error('pairing-missing-transport');
  const atAddress = relay ? [] : hosts.filter((host) => !host.relay && sameAddress(host.apiUrl || host.url, url));
  const issuerId = relay?.serverId ?? redeemed.serverId
    ?? (atAddress.some((host) => host.serverId) ? await serverIdAt(url, redeemed.requestHeaders) : undefined);
  const mayRenewUnnamed = Boolean(issuerId) || !atAddress.some((host) => host.serverId);
  const existing = hosts.find((host) => redeemed.instanceId && host.instanceId === redeemed.instanceId)
    ?? (relay
      ? hosts.find((host) => host.relay?.serverId === relay.serverId)
      : atAddress.find((host) => host.serverId && host.serverId === issuerId) ?? atAddress.find((host) => mayRenewUnnamed && !host.serverId));
  const hostId = existing?.id || generateUuid();
  const requestHeaders = redeemed.requestHeaders ?? existing?.requestHeaders;
  const serverId = existing?.serverId && (issuerId ?? existing.serverId);
  const sameServer = !serverId || serverId === existing?.serverId;
  const nextHost: DesktopHost = {
    ...existing,
    id: hostId,
    label: redeemed.label || existing?.label || redactSensitiveUrl(url),
    url,
    apiUrl: directUrl,
    clientToken: redeemed.token,
    relay: relay ?? (sameServer ? existing?.relay : undefined),
    serverId,
    instanceId: redeemed.instanceId ?? existing?.instanceId,
    requestHeaders,
  };
  return {
    hostId,
    hosts: existing
      ? hosts.map((host) => host.id === hostId ? nextHost : host)
      : [nextHost, ...hosts],
  };
};

export const importDesktopHostPairing = async (
  link: string,
  hosts: DesktopHost[],
  expectedServerId?: string,
  current?: () => boolean,
): Promise<DesktopHostImport> => {
  const payload = parsePairingConnectionPayload(link);
  if (!payload) throw new Error('invalid-connect-link');
  if (expectedServerId && payload.headers) throw new Error('unsupported-headers');
  if (expectedServerId && ((payload.serverId && payload.serverId !== expectedServerId)
    || payload.candidates.some((candidate) => candidate.type === 'relay' && candidate.serverId !== expectedServerId))) {
    throw new Error('server-mismatch');
  }

  const candidates = [...payload.candidates]
    .sort((a, b) => (a.type === 'relay' ? 1 : 0) - (b.type === 'relay' ? 1 : 0))
    .map((candidate): DesktopRedeemCandidate => (candidate.type === 'relay'
      ? { kind: 'relay', relay: { relayUrl: candidate.relayUrl, serverId: candidate.serverId, hostEncPubJwk: candidate.hostEncPubJwk }, grant: candidate.grant }
      : { kind: 'direct', url: candidate.url, requestHeaders: payload.headers, serverId: linkedServerId(payload) }));
  const body = { ...await desktopRedeemDevice(payload.label || 'OpenChamber Desktop'), pairingId: payload.pairingId, secret: payload.secret };
  const redeemed = await redeemDesktopHostToken(candidates, '/api/client-auth/pairing/redeem', body, expectedServerId, current);
  if (redeemed.status !== 'ok') {
    if (expectedServerId && !redeemed.answeredStatuses.length) throw new Error('connection-failed');
    throw new Error('pairing-redeem-failed');
  }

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
  return upsertRedeemedHost(hosts, { label: payload.label, directUrl: redeemed.directUrl || (expectedServerId ? undefined : firstDirectUrl), relay, token: redeemed.token, serverId: redeemed.serverId, requestHeaders: payload.headers });
};

const openClient = z.object({
  token: z.string().trim().min(1),
  serverId: z.string().trim().min(1).optional().catch(undefined),
});

export const tryOpenDesktopHost = async (choice: WindowChoice, current: () => boolean): Promise<DesktopHost | undefined> => {
  for (const address of choice.addresses) {
    const url = normalizeHostUrl(address);
    if (!url || !current() || !await answersAs(url, choice.serverId)) continue;
    const identity = await desktopRedeemDevice(choice.name);
    if (!current()) return;
    try {
      const response = await fetchBypassingRuntimeBridge(`${url}/api/client-auth/clients`, {
        method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(PAIRING_REDEEM_TIMEOUT_MS),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...identity, label: identity.deviceName }),
      });
      if (!response.ok) continue;
      const client = openClient.safeParse(await response.json());
      if (!client.success || (client.data.serverId && client.data.serverId !== choice.serverId)) continue;
      return { id: generateUuid(), label: choice.name, url, apiUrl: url, clientToken: client.data.token };
    } catch {
      continue;
    }
  }
};

const accountRouteRank = (candidate: DesktopRedeemCandidate): number => {
  if (candidate.kind === 'relay') return 2;
  return candidate.url.startsWith('https://') ? 0 : 1;
};

const accountMachineRedeemCandidates = (machine: AccountMachine): DesktopRedeemCandidate[] =>
  machine.routes
    .map((route): DesktopRedeemCandidate => (route.kind === 'relay'
      ? { kind: 'relay', relay: { relayUrl: route.relayUrl, serverId: route.serverId, hostEncPubJwk: route.hostEncPubJwk } }
      : { kind: 'direct', url: route.url }))
    .sort((left, right) => accountRouteRank(left) - accountRouteRank(right));

export const importDesktopHostFromAccount = async (
  machine: AccountMachine,
  { grant, proof }: MachineGrant,
  hosts: DesktopHost[],
  current?: () => boolean,
): Promise<DesktopHostImport> => {
  const candidates = accountMachineRedeemCandidates(machine);
  const usesRelay = candidates.some((candidate) => candidate.kind === 'relay');
  const body = { ...await desktopRedeemDevice('OpenChamber Desktop'), grant, proof, usesRelay };
  const redeemed = await redeemDesktopHostToken(candidates.filter((candidate) => candidate.kind === 'relay'), '/api/client-auth/account-grant/redeem', body, machine.serverId, current);
  if (redeemed.status !== 'ok') {
    if (redeemed.refusal) throw new Error(redeemed.refusal);
    const rejected = redeemed.answeredStatuses.some((status) => status < 500);
    throw new Error(rejected ? 'account-grant-rejected' : 'account-grant-unreachable');
  }
  const relay = redeemed.relay ?? candidates.find((candidate): candidate is Extract<DesktopRedeemCandidate, { kind: 'relay' }> => candidate.kind === 'relay')?.relay;
  const firstDirectUrl = candidates
    .map((candidate) => (candidate.kind === 'direct' ? normalizeHostUrl(candidate.url) : null))
    .find((value): value is string => Boolean(value));
  return upsertRedeemedHost(hosts, {
    label: machine.name,
    directUrl: redeemed.directUrl || firstDirectUrl,
    relay,
    token: redeemed.token,
    instanceId: machine.instanceId ?? undefined,
  });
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

  const url = new URL(normalized);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/connect' && url.searchParams.has('t')) {
    return {
      persistedUrl: url.origin,
      redeemUrl: url.toString(),
      kind: 'tunnel-connect-link',
    };
  }

  return {
    persistedUrl: normalized,
    redeemUrl: null,
    kind: 'normal-host',
  };
};

const comparableAddress = (raw: string): string | null => {
  const normalized = normalizeHostUrl(raw);
  if (!normalized) return null;
  const url = new URL(normalized);
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString();
};

export const findDesktopHostByAddress = (hosts: DesktopHost[], address: string): DesktopHost | undefined => {
  const wanted = comparableAddress(address);
  if (!wanted) return undefined;
  return hosts.find((host) => normalizeHostUrl(host.url) && comparableAddress(host.apiUrl || host.url) === wanted);
};

export const redactSensitiveUrl = (raw: string): string => {
  const normalized = normalizeHostUrl(raw);
  if (!normalized) {
    return raw;
  }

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
};

export const locationMatchesHost = (locationHref: string, hostUrl: string): boolean => {
  const normalizedCurrent = normalizeHostUrl(locationHref);
  const normalizedHost = normalizeHostUrl(hostUrl);
  if (!normalizedCurrent || !normalizedHost) {
    return false;
  }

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
  const instanceId = readString(value, 'instanceId')?.trim();
  if (instanceId) host.instanceId = instanceId;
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

  const choices = z.array(windowChoice).safeParse(raw.unpairedWindows);
  const config: DesktopHostsConfig = { hosts, defaultHostId, initialHostChoiceCompleted, localOrigin, remoteMachinesBlocked: raw.remoteMachinesBlocked === true };
  if (choices.success && !config.remoteMachinesBlocked) config.unpairedWindows = choices.data;
  return config;
};

export const attachDesktopWindow = async (choice: WindowChoice, host: DesktopHost): Promise<DesktopHost> => {
  const entry = { ...host, nodeId: choice.id, serverId: choice.serverId, label: choice.name };
  await invokeDesktop('desktop_attach_machine_window', { host: entry });
  return entry;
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
    input.renewedClientToken = config.renewedClientToken;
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
  const keptDefault = current.defaultHostId && remove.includes(current.defaultHostId) ? 'local' : current.defaultHostId;
  const next = { ...current, hosts, defaultHostId: defaultHostId === undefined ? keptDefault : defaultHostId, initialHostChoiceCompleted: true };
  await desktopHostsSet(next);
  const kept = new Set(hosts.map((host) => host.relay?.serverId));
  await forgetRelayResponses(current.hosts.flatMap(({ relay }) => (relay && !kept.has(relay.serverId) ? [relay.serverId] : [])));
  return desktopHostsGet();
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

const desktopInstallIdGet = async (): Promise<string> => {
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
