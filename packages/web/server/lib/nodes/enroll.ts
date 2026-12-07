import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import net from 'node:net';

import { z } from 'zod';

import { NodeError, failureCode, failureMessage, shortText } from './errors.js';
import { parsePairingLink } from './pairing-link.js';
import { verifyFileKeyAnswer } from './file-sealing.js';
import { MACHINE_FILE_KEY_ROUTE, SEALED_PROJECT_FILES_CAPABILITY } from '../node-self/file-seal.js';
import { installRemoteOpenChamber, listRemoteOpenChambers, shellQuote, startRemoteOpenChamber } from '../ssh/remote-openchamber.js';
import type { RemoteOpenChamber, RunRemote } from '../ssh/remote-openchamber.js';
import { ACCOUNT_API_URL_ENV, resolveAccountApiUrl } from '../openchamber-account/endpoint.js';
import { parseRelayRoute } from './registry.js';
import type { MachineWindow, NodeEnrollment, NodeRecord, NodeRoute, RelayRoute, WindowSecrets } from './registry.js';
import { windowRoutes } from './windows.js';
import { isPrivateAddress, openRouteConnection, parseJsonAnswer, sendToNode, sshArgs } from './transport.js';
import type { RouteConnection, RouteContext } from './transport.js';

const ENROLL_TIMEOUT_MS = 15_000;
const SSH_COMMAND_TIMEOUT_MS = 60_000;
const SSH_INSTALL_TIMEOUT_MS = 10 * 60_000;
const SAFE_REMOTE_COMMAND = /^[A-Za-z0-9_./~@:+=-]+(?: [A-Za-z0-9_./~@:+=-]+)*$/;
const STDERR_CHARACTERS = 400;

const accountApiOverride = () => (process.env[ACCOUNT_API_URL_ENV]?.trim() ? resolveAccountApiUrl(process.env) : null);

const healthSchema = z.object({ serverId: z.string().min(1).optional(), openchamberVersion: z.string().optional() });
const createdClientSchema = z.object({ client: z.object({ id: z.string(), clientKind: z.string().nullable() }), token: z.string().startsWith('oc_client_') });
const redeemedSchema = z.object({ client: z.object({ id: z.string(), clientKind: z.string().nullable() }), clientToken: z.string().startsWith('oc_client_') });
const statusSchema = z.object({
  v: z.literal(1),
  serverId: z.string(),
  name: z.string(),
  version: z.string(),
  platform: z.string(),
  capabilities: z.array(z.string()),
}).passthrough();
const refusalSchema = z.object({ code: z.string() });
const connectUrlSchema = z.object({ connectUrl: z.string().min(1) });
const candidatesSchema = z.object({
  candidates: z.array(z.object({ type: z.string() }).passthrough()),
});
const SKIPPED_CANDIDATE_CODES = new Set(['node_unreachable', 'not_openchamber', 'https_required', 'server_mismatch', 'ssh_not_connected']);

export interface HubIdentity {
  serverId: string;
  label: string;
  version: string;
}

export type EnrollRequest =
  | { method: 'pairing'; link: string }
  | { method: 'password'; url: string; password: string | null }
  | { method: 'ssh'; destination: string; port: number; command: string | null; install: boolean }
  | ExternalEnrollRequest;

export interface ObtainedClient {
  clientId: string;
  clientKind: string | null;
  token: string;
}

export interface ExternalEnrollRequest {
  method: 'external';
  source: string;
  serverId: string;
  label: string | null;
  routes: NodeRoute[];
  obtain: (connection: RouteConnection, route: NodeRoute, hub: HubIdentity) => Promise<ObtainedClient>;
}

export const assertSafeToSendSecret = async (url: string) => {
  const parsed = new URL(url);
  if (parsed.protocol === 'https:') return;
  if (parsed.protocol !== 'http:') throw new NodeError('invalid_url', 'Use an http:// or https:// address');
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost') return;
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((entry) => entry.address);
  if (addresses.length === 0) throw new NodeError('node_unreachable', `${host} does not resolve`);
  if (!addresses.every(isPrivateAddress)) {
    throw new NodeError('https_required', 'This address is not on your own network, so the hub sends a password or a pairing secret to it only over https');
  }
};

const normalizeBaseUrl = (value: string) => {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
    return parsed.origin;
  } catch {
    throw new NodeError('invalid_url', 'Use an address such as http://192.168.1.20:3000');
  }
};

const readHealth = async (connection: RouteConnection) => {
  const answer = await sendToNode(connection, { path: '/health', timeoutMs: ENROLL_TIMEOUT_MS });
  const health = answer.status === 200 ? parseJsonAnswer(answer, healthSchema) : null;
  if (!health) throw new NodeError('not_openchamber', 'No OpenChamber answered at this address');
  if (!health.serverId) throw new NodeError('needs_update', 'This OpenChamber is too old to be added as a machine; update it first');
  return { serverId: health.serverId, version: health.openchamberVersion ?? null };
};

const readStatus = async (connection: RouteConnection, token: string) => {
  const answer = await sendToNode(connection, { path: '/api/openchamber/node/status', headers: { authorization: `Bearer ${token}` }, timeoutMs: ENROLL_TIMEOUT_MS });
  if (answer.status === 404) return null;
  const status = answer.status === 200 ? parseJsonAnswer(answer, statusSchema) : null;
  if (!status) throw new NodeError('node_refused', `The machine refused the hub's token (status ${answer.status})`);
  return status;
};

const cookieOf = (setCookie: string[] | undefined) => {
  const pair = setCookie?.[0]?.split(';')[0]?.trim() ?? '';
  return pair.includes('=') ? pair : null;
};

const createClientWithPassword = async (connection: RouteConnection, password: string | null, hub: HubIdentity) => {
  let cookie: string | null = null;
  if (password) {
    const login = await sendToNode(connection, { method: 'POST', path: '/auth/session', body: JSON.stringify({ password }), timeoutMs: ENROLL_TIMEOUT_MS });
    if (login.status === 403) throw new NodeError('password_refused_here', 'This address only accepts a pairing link; password login is off for public addresses');
    cookie = login.status === 200 ? cookieOf(login.headers['set-cookie']) : null;
    if (!cookie) throw new NodeError('wrong_password', 'The machine did not accept the password');
  }
  const created = await sendToNode(connection, {
    method: 'POST',
    path: '/api/client-auth/clients',
    headers: cookie ? { cookie } : {},
    body: JSON.stringify({ label: hub.label, clientKind: 'hub', hubServerId: hub.serverId }),
    timeoutMs: ENROLL_TIMEOUT_MS,
  });
  if (created.status === 401) throw new NodeError('password_required', 'This machine has a UI password; enter it to add the machine');
  if (created.status === 403) throw new NodeError('refused_by_policy', 'The machine does not accept hubs');
  const result = created.status === 201 ? parseJsonAnswer(created, createdClientSchema) : null;
  if (!result) throw new NodeError('enroll_failed', `The machine did not issue a token (status ${created.status})`);
  return { clientId: result.client.id, clientKind: result.client.clientKind, token: result.token };
};

const exchangeDeviceToken = async (connection: RouteConnection, deviceToken: string, hub: HubIdentity) => {
  const answer = await sendToNode(connection, {
    method: 'POST',
    path: '/api/client-auth/clients/hub-exchange',
    headers: { authorization: `Bearer ${deviceToken}` },
    body: JSON.stringify({ hubServerId: hub.serverId, label: hub.label }),
    timeoutMs: ENROLL_TIMEOUT_MS,
  });
  if (answer.status === 401) throw new NodeError('node_refused', 'The machine no longer accepts the token this computer was paired with; connect it again');
  if (answer.status === 403) {
    const refusal = parseJsonAnswer(answer, refusalSchema)?.code;
    if (refusal === 'account_access_revoked') throw new NodeError(refusal, 'The machine revoked this computer\'s access');
    if (refusal === 'hub_held_by_another_device') throw new NodeError(refusal, 'Another device of yours already connected this computer as a machine there');
    throw new NodeError('refused_by_policy', 'The machine does not accept hubs');
  }
  const result = answer.status === 201 ? parseJsonAnswer(answer, createdClientSchema) : null;
  if (!result) throw new NodeError('needs_update', 'That OpenChamber is too old to show its sessions here; update it first');
  return { clientId: result.client.id, clientKind: result.client.clientKind, token: result.token };
};

const redeemPairing = async (connection: RouteConnection, pairing: { pairingId: string; secret: string }, hub: HubIdentity) => {
  const answer = await sendToNode(connection, {
    method: 'POST',
    path: '/api/client-auth/pairing/redeem',
    body: JSON.stringify({
      pairingId: pairing.pairingId,
      secret: pairing.secret,
      clientKind: 'hub',
      hubServerId: hub.serverId,
      clientLabel: hub.label,
      deviceName: hub.label,
      devicePlatform: process.platform,
    }),
    timeoutMs: ENROLL_TIMEOUT_MS,
  });
  if (answer.status === 429) throw new NodeError('pairing_rate_limited', 'Too many pairing attempts on that machine; wait a minute and try again');
  const result = answer.status === 200 ? parseJsonAnswer(answer, redeemedSchema) : null;
  if (!result) throw new NodeError('pairing_refused', 'The machine refused the link: it expired, was used already, or was not made for another OpenChamber');
  return { clientId: result.client.id, clientKind: result.client.clientKind, token: result.clientToken };
};

const runSsh = (args: string[], timeoutMs = SSH_COMMAND_TIMEOUT_MS) => new Promise<string>((resolve, reject) => {
  execFile('ssh', args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
    if (!error) {
      resolve(stdout);
      return;
    }
    const detail = shortText(String(stderr || '')).slice(0, STDERR_CHARACTERS);
    if (/unknown option|unknown argument|--kind/i.test(detail)) {
      reject(new NodeError('needs_update', 'OpenChamber on that machine is too old to be added as a machine; update it first'));
      return;
    }
    if (/not found|no such file/i.test(detail)) {
      reject(new NodeError('openchamber_missing', `OpenChamber was not found on that machine: ${detail}`));
      return;
    }
    reject(new NodeError('ssh_failed', detail || failureMessage(error)));
  });
});

const enrollOver = async (route: NodeRoute, connection: RouteConnection, hub: HubIdentity, obtain: () => Promise<{ clientId: string; clientKind: string | null; token: string }>, expectedServerIds: string[], source: string, label: string | null = null) => {
  const health = await readHealth(connection);
  if (expectedServerIds.length > 0 && !expectedServerIds.includes(health.serverId)) {
    throw new NodeError('server_mismatch', 'A different OpenChamber answered at this address than the one the link was made on');
  }
  if (health.serverId === hub.serverId) throw new NodeError('own_server', 'This is the computer you are on');
  const client = await obtain();
  if (client.clientKind !== 'hub') throw new NodeError('needs_update', 'That OpenChamber is too old to know hubs; update it first');
  const status = await readStatus(connection, client.token);
  const enrollment: NodeEnrollment = {
    name: status?.name ?? label ?? new URL(`http://${connection.host}`).hostname,
    serverId: health.serverId,
    source,
    routes: [route],
    clientId: client.clientId,
    token: client.token,
    last: status ? { version: status.version, platform: status.platform, capabilities: status.capabilities } : { version: health.version ?? '', platform: '', capabilities: [] },
  };
  if (status?.capabilities.includes(SEALED_PROJECT_FILES_CAPABILITY)) {
    const proof = await sendToNode(connection, { path: MACHINE_FILE_KEY_ROUTE, headers: { authorization: `Bearer ${client.token}` }, timeoutMs: ENROLL_TIMEOUT_MS }).catch(() => null);
    if (proof?.status === 200) enrollment.fileKey = await verifyFileKeyAnswer(proof.text, enrollment);
  }
  return enrollment;
};

const readRelayCandidate = async (connection: RouteConnection, token: string, serverId: string) => {
  const answer = await sendToNode(connection, { path: '/api/client-auth/connection/candidates', headers: { authorization: `Bearer ${token}` }, timeoutMs: ENROLL_TIMEOUT_MS }).catch(() => null);
  const parsed = answer?.status === 200 ? parseJsonAnswer(answer, candidatesSchema) : null;
  const routes = (parsed?.candidates ?? []).flatMap((candidate) => {
    if (candidate.type !== 'relay') return [];
    const route = parseRelayRoute(candidate);
    return route && route.serverId === serverId ? [route] : [];
  });
  return routes[0] ?? null;
};

export function createNodeEnrollment({ hubIdentity, context, installSpec }: { hubIdentity: () => Promise<HubIdentity>; context: RouteContext; installSpec: () => string }) {
  const { controlDirectory } = context;
  const withConnection = async <Result,>(route: NodeRoute, work: (connection: RouteConnection) => Promise<Result>) => {
    const connection = openRouteConnection(route, context);
    try {
      return await work(connection);
    } finally {
      connection.close();
    }
  };

  const byPassword = async (url: string, password: string | null, hub: HubIdentity) => {
    const base = normalizeBaseUrl(url);
    await assertSafeToSendSecret(base);
    const route: NodeRoute = { kind: 'direct', url: base };
    return withConnection(route, async (connection) => withRelayFallback(await enrollOver(route, connection, hub, () => createClientWithPassword(connection, password, hub), [], 'password'), connection, null));
  };

  const confirmThroughRelay = async (route: RelayRoute, token: string) => {
    await withConnection(route, (connection) => readStatus(connection, token)).catch(() => null);
  };

  const withRelayFallback = async (enrollment: NodeEnrollment, connection: RouteConnection, linkRelay: RelayRoute | null) => {
    if (enrollment.routes.some((route) => route.kind === 'relay')) return enrollment;
    const listed = await readRelayCandidate(connection, enrollment.token, enrollment.serverId);
    const relay = [listed, linkRelay?.serverId === enrollment.serverId ? linkRelay : null]
      .find((candidate) => candidate !== null && context.relay.allows(candidate)) ?? null;
    if (!relay) return enrollment;
    await confirmThroughRelay(relay, enrollment.token);
    return { ...enrollment, routes: [...enrollment.routes, relay] };
  };

  const byPairing = async (link: string, hub: HubIdentity) => {
    const pairing = parsePairingLink(link);
    if (!pairing) throw new NodeError('invalid_link', 'This is not a valid or current OpenChamber pairing link');
    const linkRelays = pairing.relays.flatMap((relay) => {
      const route = parseRelayRoute(relay);
      return route ? [route] : [];
    });
    const relays = linkRelays.filter((route) => context.relay.allows(route));
    if (pairing.directUrls.length === 0 && relays.length === 0) {
      if (linkRelays.length > 0) throw new NodeError('relay_not_allowed', 'This link reaches the machine only through a relay your administrator does not allow');
      throw new NodeError('invalid_link', 'This link names no address or relay the hub can use');
    }
    const redeemOver = (route: NodeRoute) => withConnection(route, async (connection) => {
      const enrollment = await enrollOver(route, connection, hub, () => redeemPairing(connection, pairing, hub), pairing.serverId ? [pairing.serverId] : pairing.relayServerIds, 'pairing', pairing.label);
      return withRelayFallback(enrollment, connection, relays[0] ?? null);
    });
    let lastError: Error | null = null;
    let mismatch: NodeError | null = null;
    const attempt = async (route: NodeRoute) => {
      try {
        if (route.kind === 'direct') await assertSafeToSendSecret(route.url);
        return await redeemOver(route);
      } catch (error) {
        if (error instanceof NodeError && !SKIPPED_CANDIDATE_CODES.has(error.code)) throw error;
        if (error instanceof NodeError && error.code === 'server_mismatch') mismatch = error;
        lastError = error instanceof Error ? error : new Error(String(error));
        return null;
      }
    };
    const candidates: NodeRoute[] = [...pairing.directUrls.map((url): NodeRoute => ({ kind: 'direct', url })), ...relays];
    for (const route of candidates) {
      const enrolled = await attempt(route);
      if (enrolled) return enrolled;
    }
    throw mismatch ?? lastError ?? new NodeError('node_unreachable', 'No address in the link answered');
  };

  const ensureInstalled = async (destination: string, port: number, hub: HubIdentity) => {
    const run: RunRemote = (script) => runSsh(sshArgs(destination, controlDirectory, [], `sh -lc ${shellQuote(script)}`), SSH_INSTALL_TIMEOUT_MS);
    const pick = (found: RemoteOpenChamber[]) => found.find((candidate) => candidate.version === hub.version) ?? null;
    let binary = pick(await listRemoteOpenChambers(run));
    if (!binary) {
      await installRemoteOpenChamber(run, installSpec());
      const found = await listRemoteOpenChambers(run);
      binary = pick(found) ?? found[0] ?? null;
    }
    if (!binary) throw new NodeError('openchamber_missing', 'OpenChamber was installed on that machine but its command could not be found');
    const running = await run(`curl -sf -o /dev/null --max-time 3 http://127.0.0.1:${port}/health && echo up || echo down`).catch(() => 'down');
    if (running.trim() !== 'up') await startRemoteOpenChamber(run, { binPath: binary.binPath, port, bindHost: '127.0.0.1', password: null, accountApiUrl: accountApiOverride() });
    return binary.binPath;
  };

  const bySsh = async (destination: string, port: number, command: string | null, install: boolean, hub: HubIdentity) => {
    const installed = install ? await ensureInstalled(destination, port, hub) : null;
    const remoteCommand = (installed ?? command ?? 'openchamber').trim();
    if (!SAFE_REMOTE_COMMAND.test(remoteCommand)) throw new NodeError('invalid_command', 'The command may hold letters, digits, spaces and . / ~ @ : + = - _ only');
    const args = sshArgs(destination, controlDirectory, [], `${remoteCommand} connect-url --json --kind hub --port ${port}`);
    const output = await runSsh(args);
    const parsed = (() => {
      try {
        return connectUrlSchema.safeParse(JSON.parse(output.slice(output.indexOf('{'))));
      } catch {
        return null;
      }
    })();
    if (!parsed?.success) throw new NodeError('enroll_failed', 'The machine did not hand out a pairing link');
    const pairing = parsePairingLink(parsed.data.connectUrl);
    if (!pairing) throw new NodeError('enroll_failed', 'The machine handed out a link the hub cannot read');
    const route: NodeRoute = { kind: 'ssh', destination: destination.trim(), port };
    if (command) route.command = remoteCommand;
    return withConnection(route, async (connection) => withRelayFallback(await enrollOver(route, connection, hub, () => redeemPairing(connection, pairing, hub), pairing.serverId ? [pairing.serverId] : pairing.relayServerIds, 'ssh'), connection, pairing.relays.map(parseRelayRoute).find((route) => route !== null && context.relay.allows(route)) ?? null));
  };

  const byExternal = async (request: ExternalEnrollRequest, hub: HubIdentity) => {
    const listedRelays = request.routes.filter((candidate): candidate is RelayRoute => candidate.kind === 'relay' && candidate.serverId === request.serverId && context.relay.allows(candidate));
    let lastError: Error | null = null;
    for (const route of request.routes) {
      if (route.kind === 'relay' && !context.relay.allows(route)) continue;
      try {
        const enrollment = await withConnection(route, async (connection) => enrollOver(route, connection, hub, () => request.obtain(connection, route, hub), [request.serverId], request.source, request.label));
        const relays = listedRelays.filter((relay) => !enrollment.routes.some((saved) => saved.kind === 'relay' && saved.relayUrl === relay.relayUrl));
        return { ...enrollment, routes: [...enrollment.routes, ...relays] };
      } catch (error) {
        if (failureCode(error) === 'already_added') throw error;
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }
    throw lastError ?? new NodeError('node_unreachable', 'No route to this machine answered');
  };

  const enroll = async (request: EnrollRequest) => {
    const hub = await hubIdentity();
    switch (request.method) {
      case 'external': return byExternal(request, hub);
      case 'password': return byPassword(request.url, request.password, hub);
      case 'pairing': return byPairing(request.link, hub);
      case 'ssh': return bySsh(request.destination, request.port, request.command, request.install, hub);
    }
  };

  const link = async (saved: SavedWindows, joins: (serverId: string) => boolean = () => false): Promise<NodeEnrollment | { joins: string }> => {
    const hub = await hubIdentity();
    let lastError: Error | null = null;
    for (const { window, secrets } of saved.windows) {
      const deviceToken = secrets?.clientToken;
      for (const route of windowRoutes(window, secrets).filter((candidate) => candidate.kind !== 'relay' || context.relay.allows(candidate))) {
        try {
          return await withConnection(route, async (connection) => {
            const { serverId } = await readHealth(connection);
            if (serverId !== hub.serverId && (!saved.serverId || saved.serverId === serverId) && joins(serverId)) return { joins: serverId };
            const obtain = () => (deviceToken ? exchangeDeviceToken(connection, deviceToken, hub) : createClientWithPassword(connection, null, hub));
            return withRelayFallback(await enrollOver(route, connection, hub, obtain, saved.serverId ? [saved.serverId] : [], 'desktop', saved.name), connection, null);
          });
        } catch (error) {
          if (error instanceof NodeError && !SKIPPED_CANDIDATE_CODES.has(error.code)) throw error;
          lastError = error instanceof Error ? error : new Error(String(error));
        }
      }
    }
    throw lastError ?? new NodeError('node_unreachable', 'This computer has no address it can reach the machine by');
  };

  return { enroll, link };
}

export interface SavedWindows {
  name: string;
  serverId: string;
  windows: { window: MachineWindow; secrets: WindowSecrets | undefined }[];
}

export const revokeOnNode = async (node: NodeRecord, connection: RouteConnection, token: string) => {
  const answer = await sendToNode(connection, {
    method: 'DELETE',
    path: `/api/client-auth/clients/${encodeURIComponent(node.clientId)}`,
    headers: { authorization: `Bearer ${token}` },
    timeoutMs: ENROLL_TIMEOUT_MS,
  });
  return answer.status === 200 || answer.status === 404;
};
