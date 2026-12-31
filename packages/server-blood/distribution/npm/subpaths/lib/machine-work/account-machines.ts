import fs from 'node:fs/promises';
import { join } from 'node:path';
import { checkRoutes, dialableRoutes, type DeviceKeyAccess } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../native.js';
import { failureMessage, NodeError } from '../nodes/errors.js';
import { parseJsonAnswer, parseJsonOrNull, sendToNode } from '../nodes/transport.js';
import { connectAsThisDevice } from '../openchamber-account/routes.js';
import type { NodeRecord, NodeRoute } from '../nodes/registry.js';
import type { ExternalEnrollRequest } from '../../../contracts/lib/nodes/enroll.js';
import type * as API from '../../../contracts/lib/machine-work/account-machines.js';
export type { AccountMachinesDependencies, AccountMachineState, AccountMachineView } from '../../../contracts/lib/machine-work/account-machines.js';

type Dependencies = API.AccountMachinesDependencies;
type Machine = NonNullable<Awaited<ReturnType<ReturnType<Dependencies['account']>['machines']>>>[number];
type Failure = { at: number; error: string };
type Known = { connecting: Set<string>; seen: Set<string>; autoConnect: boolean };
type Wanted = Known & { force: string | null; liveOf: Dependencies['hub']['liveOfNode']; now: () => number };
const viewOf = binding<(machine: Machine, node: string | null, failure: Failure | null, known: Known & { ready: boolean }) =>
  API.AccountMachineView>('machineWork.machineView');
const connects = binding<(machine: Machine, node: NodeRecord | null, failure: Failure | null, wanted: Wanted) => boolean>('machineWork.machineConnects');

const seenFile = z.object({ seen: z.array(z.string()) });
const redeemed = z.object({ client: z.object({ id: z.string(), clientKind: z.string().nullable() }), clientToken: z.string().min(1) });
const refused = z.object({ code: z.string() });
const failed = (message: string) => new NodeError('enroll_failed', message);
const isComputer = (machine: Machine) => !machine.current && machine.surface !== 'mobile' && machine.surface !== 'browser';
const routesOf = (machine: Machine) => machine.routes.map((route): NodeRoute => route.kind === 'direct' ? { kind: 'direct', url: route.url }
  : { kind: 'relay', relayUrl: route.relayUrl, serverId: route.serverId, hostEncPubJwk: route.hostEncPubJwk });

export const createAccountMachines: typeof API.createAccountMachines = ({
  hub, account, keys, isBlocked, autoConnect, now = Date.now, logger = console,
}) => {
  const failures = new Map<string, Failure>();
  const connecting = new Set<string>();
  const instances = new Map<string, string>();
  const path = join(hub.dataDir, 'account-machines.json');
  let seen: Set<string> | undefined;
  let syncing: Promise<API.AccountMachineView[]> | null = null;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  async function readSeen() {
    if (seen) return seen;
    const raw = await fs.readFile(path, 'utf8').catch(() => null);
    const parsed = raw === null ? undefined : seenFile.safeParse(parseJsonOrNull(raw));
    if (parsed?.success === false) logger.warn('[machine-work] account-machines.json is unreadable, so removed account machines may connect again');
    seen = new Set(parsed?.data?.seen);
    return seen;
  }
  async function remember(servers: string[]) {
    const all = await readSeen();
    const size = all.size;
    for (const id of servers) all.add(id);
    if (all.size === size) return;
    const temporary = `${path}.${process.pid}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify({ seen: [...all] }), { mode: 0o600 });
      await fs.rename(temporary, path);
    } catch (error) { logger.warn(`[machine-work] could not save account machines: ${failureMessage(error)}`); }
  }
  const owner = () => account().lease()?.accountId ?? null;
  async function changed(serverId: string, renewing?: string) {
    const node = (await hub.knownNodes()).find(item => item.serverId === serverId);
    if (renewing && node?.id !== renewing) return true;
    return node !== undefined && !(node.source === 'account' && hub.liveOfNode(node.id).reach === 'refused');
  }
  const obtain = (accountId: string, machine: Machine, device: DeviceKeyAccess, renewing?: string): ExternalEnrollRequest['obtain'] =>
    async (connection, route, self) => {
      const { instanceId, serverId, id: machineDeviceId } = machine;
      if (!instanceId) throw failed('This machine does not run OpenChamber as a server of the account');
      if (serverId && await changed(serverId, renewing)) throw new NodeError('already_added', 'The machine registration changed');
      const grant = await connectAsThisDevice(account(), device, accountId, { instanceId, machineDeviceId });
      if (grant.status === 'needs_enrolment' || grant.status === 'needs_setup') throw failed('This computer does not hold the account keys yet');
      if (grant.status !== 'ok') throw failed(`The account refused a connection (${grant.status})`);
      const answer = await sendToNode(connection, {
        method: 'POST', path: '/api/client-auth/account-grant/redeem', timeoutMs: 20000,
        body: JSON.stringify({
          grant: grant.grant, proof: grant.proof, clientKind: 'hub', hubServerId: self.serverId, clientLabel: self.label, usesRelay: route.kind === 'relay',
        }),
      });
      const data = answer.status === 200 ? parseJsonAnswer(answer, redeemed) : null;
      if (data) return { clientId: data.client.id, clientKind: data.client.clientKind, token: data.clientToken };
      if (answer.status === 403 && parseJsonAnswer(answer, refused)?.code === 'machine_access_off') {
        throw failed('This machine does not let your other machines use it. Turn it on there in Settings › Machines.');
      }
      throw failed(`The machine refused the account connection (${answer.status})`);
    };
  async function connect(accountId: string, machine: Machine, device: DeviceKeyAccess, renewing?: string) {
    const { serverId, name } = machine;
    if (!serverId) return;
    connecting.add(serverId);
    try {
      const { node } = await hub.addNode({
        method: 'external', source: 'account', serverId, label: name, routes: routesOf(machine), obtain: obtain(accountId, machine, device, renewing),
      });
      failures.delete(serverId);
      await remember([serverId]);
      logger.info(`[machine-work] connected account machine ${name}`);
      return node;
    } catch (error) {
      if (error instanceof NodeError && error.code === 'already_added') return;
      failures.set(serverId, { at: now(), error: failureMessage(error) });
      logger.warn(`[machine-work] could not connect account machine ${name}: ${failureMessage(error)}`);
      if (renewing) throw error;
    } finally { connecting.delete(serverId); }
  }
  const registry = async () => new Map((await hub.knownNodes()).map(node => [node.serverId, node]));
  const failureOf = ({ serverId }: Machine) => (serverId ? failures.get(serverId) : undefined) ?? null;

  async function run(connectMissing: boolean, force: string | null) {
    const accountId = owner();
    const device = keys();
    if (!accountId || isBlocked()) return [];
    const listed = await account().machines(accountId);
    if (!listed) return [];
    const members = device ? await device.members(accountId) : null;
    const machines = (await checkRoutes(members, listed)).filter(isComputer).map(machine => ({ ...machine, routes: dialableRoutes(machine) }));
    for (const { serverId, instanceId } of machines) if (serverId && instanceId) instances.set(serverId, instanceId);
    const nodes = await registry();
    await remember(machines.flatMap(({ serverId }) => serverId && nodes.has(serverId) ? [serverId] : []));
    const known: Known = { connecting, seen: await readSeen(), autoConnect };
    if (connectMissing && device && members) {
      const wanted: Wanted = { ...known, force, liveOf: id => hub.liveOfNode(id), now };
      for (const machine of machines) {
        const node = (machine.serverId ? nodes.get(machine.serverId) : undefined) ?? null;
        if (connects(machine, node, failureOf(machine), wanted)) await connect(accountId, machine, device);
      }
    }
    const current = await registry();
    return machines.map(machine => viewOf(machine, (machine.serverId ? current.get(machine.serverId)?.id : undefined) ?? null,
      failureOf(machine), { ...known, ready: members !== null }));
  }
  function sync() {
    syncing ??= run(true, null).finally(() => { syncing = null; });
    return syncing;
  }
  function schedule(delay: number) {
    if (stopped) return;
    timer = setTimeout(() => {
      void sync().catch(error => logger.warn(`[machine-work] account machines: ${failureMessage(error)}`)).finally(() => schedule(180000));
    }, delay);
    timer.unref();
  }
  const settled = async () => { await syncing?.catch(() => undefined); };
  return {
    start() { if (autoConnect) schedule(15000); },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    async wake(serverId) {
      const instance = instances.get(serverId);
      if (instance && owner()) await account().wake(instance);
    },
    async list() {
      const views = await run(false, null);
      if (views.some(({ state, serverId }) => state === 'connecting' && serverId && !connecting.has(serverId))) void sync().catch(() => undefined);
      return views;
    },
    async connectNow(serverId) {
      failures.delete(serverId);
      await settled();
      return run(true, serverId);
    },
    async renew(nodeId, serverId) {
      await settled();
      const accountId = owner();
      const device = keys();
      if (!accountId || !device || isBlocked()) return null;
      const listed = await account().machines(accountId);
      if (!listed) return null;
      const members = await device.members(accountId);
      const [machine] = await checkRoutes(members, listed.filter(item => item.serverId === serverId && item.instanceId && isComputer(item)));
      if (!machine || !members || await changed(serverId, nodeId)) return null;
      const routes = dialableRoutes(machine);
      return routes.length ? await connect(accountId, { ...machine, routes }, device, nodeId) ?? null : null;
    },
  };
};
