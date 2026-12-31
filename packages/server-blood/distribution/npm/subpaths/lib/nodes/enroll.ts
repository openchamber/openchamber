import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import { binding } from '../../native.js';
import { MACHINE_FILE_KEY_ROUTE, SEALED_PROJECT_FILES_CAPABILITY } from '../node-self/file-seal.js';
import { ACCOUNT_API_URL_ENV, resolveAccountApiUrl } from '../openchamber-account/endpoint.js';
import { installRemoteOpenChamber, listRemoteOpenChambers, shellQuote, startRemoteOpenChamber } from '../ssh/remote-openchamber.js';
import { failureCode, failureMessage, NodeError, shortText } from './errors.js';
import { verifyFileKeyAnswer } from './file-sealing.js';
import { parsePairingLink } from './pairing-link.js';
import { parseRelayRoute } from './registry.js';
import { chooseRoute } from './route-choice.js';
import { isPrivateAddress, openRouteConnection, parseJsonAnswer, sendToNode, sshArgs } from './transport.js';
import { windowRoutes } from './windows.js';
import type { NodeEnrollment, NodeRoute, RelayRoute } from './registry.js';
import type { PairingLink } from '../../../contracts/lib/nodes/pairing-link.js';
import type { RouteConnection } from '../../../contracts/lib/nodes/transport.js';
import type * as API from '../../../contracts/lib/nodes/enroll.js';
export type * from '../../../contracts/lib/nodes/enroll.js';

type Hub = API.HubIdentity;
type Client = API.ObtainedClient;
type Health = { serverId: string; version: string | null };
type Enrolled = Awaited<ReturnType<ReturnType<typeof API.createNodeEnrollment>['enroll']>>;
type Kind = 'session' | 'client' | 'exchange' | 'redeem';
const refusal = binding<(kind: Kind, status: number, code?: string) => [code: string, message: string] | null>('spaces.enrollRefusal');
const timeoutMs = 15000;
const health = z.object({ serverId: z.string().min(1).optional(), openchamberVersion: z.string().optional() });
const owner = z.object({ id: z.string(), clientKind: z.string().nullable() });
const token = z.string().startsWith('oc_client_');
const issued = z.object({ client: owner, token });
const redeemed = z.object({ client: owner, clientToken: token });
const denied = z.object({ code: z.string() });
const status = z.looseObject({
  v: z.literal(1), serverId: z.string(), name: z.string(), version: z.string(), platform: z.string(), capabilities: z.array(z.string()),
});
const printed = z.object({ connectUrl: z.string().min(1) });
const listed = z.object({ candidates: z.array(z.looseObject({ type: z.string() })) });
const skippable = new Set(['node_unreachable', 'not_openchamber', 'https_required', 'server_mismatch', 'ssh_not_connected']);
const bearer = (value: string) => ({ authorization: `Bearer ${value}` });
const wrongServer = (message: string) => new NodeError('server_mismatch', message);
const outdated = (message: string) => new NodeError('needs_update', message);
const unanswered = () => new NodeError('node_unreachable', 'No route to this machine answered');
const caught = <Failure,>(error: Failure) => error instanceof Error ? error : new Error(String(error));

export const assertSafeToSendSecret: typeof API.assertSafeToSendSecret = async value => {
  const { protocol, hostname } = new URL(value);
  if (protocol === 'https:') return;
  if (protocol !== 'http:') throw new NodeError('invalid_url', 'Use an http:// or https:// address');
  const host = hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost') return;
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map(entry => entry.address);
  if (!addresses.length) throw new NodeError('node_unreachable', `${host} does not resolve`);
  if (addresses.every(isPrivateAddress)) return;
  throw new NodeError('https_required', 'This address is not on your own network, so the hub sends a password or a pairing secret to it only over https');
};
function post(connection: RouteConnection, path: string, body: Record<string, string | null>, headers = {}) {
  return sendToNode(connection, { method: 'POST', path, headers, body: JSON.stringify(body), timeoutMs });
}
function check(kind: Kind, code: number, detail?: string) {
  const reason = refusal(kind, code, detail);
  if (reason) throw new NodeError(...reason);
}
async function inspect(connection: RouteConnection, hub: Hub, expected: string[]): Promise<Health> {
  const answer = await sendToNode(connection, { path: '/health', timeoutMs });
  const data = answer.status === 200 ? parseJsonAnswer(answer, health) : null;
  if (!data?.serverId) {
    if (data?.openchamberVersion) throw outdated('This OpenChamber is too old to be added as a machine; update it first');
    throw new NodeError('not_openchamber', 'No OpenChamber answered at this address');
  }
  const { serverId, openchamberVersion } = data;
  if (expected.length && !expected.includes(serverId)) {
    throw wrongServer('A different OpenChamber answered at this address than the one the link was made on');
  }
  if (serverId === hub.serverId) throw new NodeError('own_server', 'This is the computer you are on');
  connection.expect?.(serverId);
  return { serverId, version: openchamberVersion ?? null };
}
async function signIn(connection: RouteConnection, password: string | null, hub: Hub): Promise<Client> {
  let headers = {};
  if (password) {
    const login = await post(connection, '/auth/session', { password });
    const cookie = login.headers['set-cookie']?.[0]?.split(';')[0]?.trim();
    check('session', login.status === 200 && !cookie?.includes('=') ? 401 : login.status);
    headers = { cookie };
  }
  const answer = await post(connection, '/api/client-auth/clients', { label: hub.label, clientKind: 'hub', hubServerId: hub.serverId }, headers);
  check('client', answer.status);
  const data = answer.status === 201 ? parseJsonAnswer(answer, issued) : null;
  if (!data) throw new NodeError('enroll_failed', `The machine did not issue a token (status ${answer.status})`);
  return { clientId: data.client.id, clientKind: data.client.clientKind, token: data.token };
}
async function exchange(connection: RouteConnection, device: string, hub: Hub): Promise<Client> {
  const answer = await post(connection, '/api/client-auth/clients/hub-exchange', { hubServerId: hub.serverId, label: hub.label }, bearer(device));
  check('exchange', answer.status, answer.status === 403 ? parseJsonAnswer(answer, denied)?.code : undefined);
  const data = answer.status === 201 ? parseJsonAnswer(answer, issued) : null;
  if (!data) throw outdated('That OpenChamber is too old to show its sessions here; update it first');
  return { clientId: data.client.id, clientKind: data.client.clientKind, token: data.token };
}
async function redeem(connection: RouteConnection, { pairingId, secret }: PairingLink, hub: Hub): Promise<Client> {
  const answer = await post(connection, '/api/client-auth/pairing/redeem', {
    pairingId, secret, clientKind: 'hub', hubServerId: hub.serverId, clientLabel: hub.label, deviceName: hub.label, devicePlatform: process.platform,
  });
  check('redeem', answer.status);
  const data = answer.status === 200 ? parseJsonAnswer(answer, redeemed) : null;
  if (!data) throw new NodeError('pairing_refused', 'The machine refused the link: it expired, was used already, or was not made for another OpenChamber');
  return { clientId: data.client.id, clientKind: data.client.clientKind, token: data.clientToken };
}
async function readStatus(connection: RouteConnection, value: string) {
  const answer = await sendToNode(connection, { path: '/api/openchamber/node/status', headers: bearer(value), timeoutMs });
  if (answer.status === 404) return null;
  const data = answer.status === 200 ? parseJsonAnswer(answer, status) : null;
  if (data) return data;
  throw new NodeError('node_refused', `The machine refused the hub's token (status ${answer.status})`);
}
async function complete(route: NodeRoute, connection: RouteConnection, machine: Health, client: Client, source: string, label: string | null = null): Promise<Enrolled> {
  if (client.clientKind !== 'hub') throw outdated('That OpenChamber is too old to know hubs; update it first');
  const report = await readStatus(connection, client.token);
  if (report && report.serverId !== machine.serverId) throw wrongServer('A different OpenChamber answered the status request');
  const { version = machine.version ?? '', platform = '', capabilities = [] } = report ?? {};
  const enrollment: NodeEnrollment = {
    name: report?.name ?? label ?? new URL(`http://${connection.host}`).hostname, serverId: machine.serverId, source, routes: [route],
    clientId: client.clientId, token: client.token, last: { version, platform, capabilities },
  };
  if (capabilities.includes(SEALED_PROJECT_FILES_CAPABILITY)) {
    const proof = await sendToNode(connection, { path: MACHINE_FILE_KEY_ROUTE, headers: bearer(client.token), timeoutMs }).catch(() => null);
    if (proof?.status === 200) enrollment.fileKey = await verifyFileKeyAnswer(proof.text, enrollment);
  }
  return { enrollment, route, connection, status: report };
}
export async function readRelayCandidate(connection: RouteConnection, value: string, serverId: string) {
  const answer = await sendToNode(connection, { path: '/api/client-auth/connection/candidates', headers: bearer(value), timeoutMs }).catch(() => null);
  const data = answer?.status === 200 ? parseJsonAnswer(answer, listed) : null;
  for (const item of data?.candidates ?? []) {
    const route = item.type === 'relay' ? parseRelayRoute(item) : null;
    if (route?.serverId === serverId) return route;
  }
  return null;
}
export const revokeOnNode: typeof API.revokeOnNode = async (node, connection, value) => {
  const answer = await sendToNode(connection, {
    method: 'DELETE', path: `/api/client-auth/clients/${encodeURIComponent(node.clientId)}`, headers: bearer(value), timeoutMs,
  });
  return answer.status === 200 || answer.status === 404;
};
const ssh = (args: string[], timeout = 60000) => new Promise<string>((resolve, reject) => {
  execFile('ssh', args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
    if (!error) return resolve(stdout);
    const detail = shortText(stderr).slice(0, 400);
    if (/unknown option|unknown argument|--kind/i.test(detail)) {
      return reject(outdated('OpenChamber on that machine is too old to be added as a machine; update it first'));
    }
    if (/not found|no such file/i.test(detail)) {
      return reject(new NodeError('openchamber_missing', `OpenChamber was not found on that machine: ${detail}`));
    }
    reject(new NodeError('ssh_failed', detail || failureMessage(error)));
  });
});
function readPrinted(output: string) {
  try { return printed.safeParse(JSON.parse(output.slice(output.indexOf('{')))).data; } catch { return undefined; }
}
function pairingOf(output: string) {
  const answer = readPrinted(output);
  if (!answer) throw new NodeError('enroll_failed', 'The machine did not hand out a pairing link');
  const pairing = parsePairingLink(answer.connectUrl);
  if (!pairing) throw new NodeError('enroll_failed', 'The machine handed out a link the hub cannot read');
  return pairing;
}
const serversOf = ({ serverId, relayServerIds }: PairingLink) => serverId ? [serverId] : relayServerIds;

export const createNodeEnrollment: typeof API.createNodeEnrollment = ({ context, hubIdentity, installSpec }) => {
  async function connect<Result extends Enrolled | { joins: string }>(route: NodeRoute, run: (connection: RouteConnection) => Promise<Result>) {
    const connection = openRouteConnection(route, context);
    let keep = false;
    try {
      const result = await run(connection);
      keep = !('joins' in result);
      return result;
    } finally { if (!keep) connection.close(); }
  }
  function withRelay(result: Enrolled, relay: RelayRoute | null | undefined) {
    const { route, enrollment } = result;
    if (route.kind !== 'relay' && relay?.serverId === enrollment.serverId && context.relay.allows(relay)) enrollment.routes.push(relay);
    return result;
  }
  async function race(routes: NodeRoute[], hub: Hub, expected: string[],
    run: (route: NodeRoute, connection: RouteConnection, machine: Health) => Promise<Enrolled>, passes: (error: Error) => boolean) {
    const open = new Set<RouteConnection>();
    const probes = new Map<NodeRoute, Promise<{ connection: RouteConnection; machine: Health }>>();
    let settled = false, last: unknown;
    async function probe(route: NodeRoute) {
      if (route.kind === 'direct') await assertSafeToSendSecret(route.url);
      if (settled) throw new NodeError('node_unreachable', 'The route is no longer being tried');
      const connection = openRouteConnection(route, context);
      open.add(connection);
      return { connection, machine: await inspect(connection, hub, expected) };
    }
    function once(route: NodeRoute) {
      const current = probes.get(route) ?? probe(route);
      probes.set(route, current);
      return current;
    }
    try {
      let left = [...routes];
      while (left.length) {
        const { winner, failures } = await chooseRoute({ routes: left, includeRelay: true, probe: once });
        const failed = new Set(failures.map(item => item.route));
        const rest = left.filter(route => !failed.has(route));
        if (!winner) {
          const fatal = failures.find(item => !passes(item.error));
          const decisive = (fatal ?? failures.find(item => failureCode(item.error) === 'server_mismatch'))?.error;
          const reason = decisive ?? last ?? failures.at(-1)?.error;
          if (fatal || !rest.length || rest.length === left.length) throw reason ?? unanswered();
          last = reason;
          left = rest;
          continue;
        }
        const { route, index, result: { connection, machine } } = winner;
        try {
          const current = last ? await inspect(connection, hub, expected) : machine;
          const result = await run(route, connection, current);
          if (route.kind === 'relay') result.enrollment.routes.push(...rest.filter(item => item.kind === 'direct'));
          open.delete(result.connection);
          return result;
        } catch (error) {
          if (!(error instanceof Error && passes(error))) throw error;
          last = error;
          left = left.filter((_, position) => position !== index);
        }
      }
      throw last ?? unanswered();
    } finally {
      settled = true;
      for (const connection of open) connection.close();
    }
  }
  async function byPassword(url: string, password: string | null, hub: Hub) {
    const address = url.trim();
    const base = URL.canParse(address) ? new URL(address) : null;
    if (base?.protocol !== 'http:' && base?.protocol !== 'https:') throw new NodeError('invalid_url', 'Use an address such as http://192.168.1.20:3000');
    await assertSafeToSendSecret(base.origin);
    const route: NodeRoute = { kind: 'direct', url: base.origin };
    return connect(route, async connection => {
      const machine = await inspect(connection, hub, []);
      return complete(route, connection, machine, await signIn(connection, password, hub), 'password');
    });
  }
  async function byPairing(link: string, hub: Hub) {
    const pairing = parsePairingLink(link);
    if (!pairing) throw new NodeError('invalid_link', 'This is not a valid or current OpenChamber pairing link');
    const offered = pairing.relays.flatMap(relay => parseRelayRoute(relay) ?? []);
    const relays = offered.filter(route => context.relay.allows(route));
    const routes: NodeRoute[] = [...pairing.directUrls.map(url => ({ kind: 'direct' as const, url })), ...relays];
    if (!routes.length) throw offered.length
      ? new NodeError('relay_not_allowed', 'This link reaches the machine only through a relay your administrator does not allow')
      : new NodeError('invalid_link', 'This link names no address or relay the hub can use');
    return race(routes, hub, serversOf(pairing), async (route, connection, machine) => withRelay(
      await complete(route, connection, machine, await redeem(connection, pairing, hub), 'pairing', pairing.label), relays[0]),
    error => !(error instanceof NodeError) || skippable.has(error.code));
  }
  async function install(destination: string, port: number, hub: Hub) {
    const run = (script: string) => ssh(sshArgs(destination, context.controlDirectory, [], `sh -lc ${shellQuote(script)}`), 600000);
    const same = (found: Awaited<ReturnType<typeof listRemoteOpenChambers>>) => found.find(item => item.version === hub.version);
    let binary = same(await listRemoteOpenChambers(run));
    if (!binary) {
      await installRemoteOpenChamber(run, installSpec());
      const found = await listRemoteOpenChambers(run);
      binary = same(found) ?? found[0];
    }
    if (!binary) throw new NodeError('openchamber_missing', 'OpenChamber was installed on that machine but its command could not be found');
    const { binPath } = binary;
    const state = await run(`curl -sf -o /dev/null --max-time 3 http://127.0.0.1:${port}/health && echo up || echo down`).catch(() => 'down');
    if (state.trim() !== 'up') await startRemoteOpenChamber(run, {
      binPath, port, bindHost: '127.0.0.1', password: null,
      accountApiUrl: process.env[ACCOUNT_API_URL_ENV]?.trim() ? resolveAccountApiUrl(process.env) : null,
    });
    return binPath;
  }
  async function bySsh(request: Extract<API.EnrollRequest, { method: 'ssh' }>, hub: Hub) {
    const { destination, port } = request;
    const installed = request.install ? await install(destination, port, hub) : null;
    const command = (installed ?? request.command ?? 'openchamber').trim();
    if (!/^[\w./~@:+=-]+(?: [\w./~@:+=-]+)*$/.test(command)) {
      throw new NodeError('invalid_command', 'The command may hold letters, digits, spaces and . / ~ @ : + = - _ only');
    }
    const pairing = pairingOf(await ssh(sshArgs(destination, context.controlDirectory, [], `${command} connect-url --json --kind hub --port ${port}`)));
    const route: NodeRoute = { kind: 'ssh', destination: destination.trim(), port, ...(request.command && { command }) };
    return connect(route, async connection => {
      const machine = await inspect(connection, hub, serversOf(pairing));
      const result = await complete(route, connection, machine, await redeem(connection, pairing, hub), 'ssh');
      return withRelay(result, pairing.relays.map(parseRelayRoute).find(relay => relay?.serverId === machine.serverId && context.relay.allows(relay)));
    });
  }
  function byExternal({ serverId, routes, obtain, source, label }: API.ExternalEnrollRequest, hub: Hub) {
    const usable = routes.filter(route => route.kind !== 'relay' || route.serverId === serverId && context.relay.allows(route));
    return race(usable, hub, [serverId], async (route, connection, machine) => {
      const result = await complete(route, connection, machine, await obtain(connection, route, hub), source, label);
      const used = route.kind === 'relay' ? route.relayUrl : null;
      result.enrollment.routes.push(...usable.filter(item => item.kind === 'relay' && item.relayUrl !== used));
      return result;
    }, error => failureCode(error) !== 'already_added');
  }
  return {
    async enroll(request) {
      const hub = await hubIdentity();
      if (request.method === 'external') return byExternal(request, hub);
      if (request.method === 'password') return byPassword(request.url, request.password, hub);
      if (request.method === 'pairing') return byPairing(request.link, hub);
      return bySsh(request, hub);
    },
    async link(saved, joins = () => false) {
      const hub = await hubIdentity();
      let last: Error | undefined;
      for (const { window, secrets } of saved.windows) {
        const device = secrets?.clientToken;
        for (const route of windowRoutes(window, secrets)) {
          if (route.kind === 'relay' && !context.relay.allows(route)) continue;
          try {
            return await connect<Enrolled | { joins: string }>(route, async connection => {
              const machine = await inspect(connection, hub, saved.serverId ? [saved.serverId] : []);
              if (joins(machine.serverId)) return { joins: machine.serverId };
              const client = device ? await exchange(connection, device, hub) : await signIn(connection, null, hub);
              return complete(route, connection, machine, client, 'desktop', saved.name);
            });
          } catch (error) {
            if (error instanceof NodeError && !skippable.has(error.code)) throw error;
            last = caught(error);
          }
        }
      }
      throw last ?? new NodeError('node_unreachable', 'This computer has no address it can reach the machine by');
    },
  };
};
