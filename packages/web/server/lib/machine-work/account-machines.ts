import fs from 'node:fs/promises';
import path from 'node:path';

import { checkRoutes, dialableRoutes, type DeviceKeyAccess } from '@openchamber/account-core';
import { z } from 'zod';

import type { ExternalEnrollRequest, ObtainedClient } from '../nodes/enroll.js';
import { NodeError } from '../nodes/errors.js';
import type { NodeRoute } from '../nodes/registry.js';
import { parseJsonAnswer, sendToNode } from '../nodes/transport.js';
import type { MachinesHubAccess } from '../nodes/wiring.js';
import type { OpenChamberAccountRuntime } from '../openchamber-account/runtime.js';
import { connectAsThisDevice } from '../openchamber-account/routes.js';
import { parseJsonOrNull } from '../nodes/transport.js';

const SYNC_EVERY_MS = 3 * 60_000;
const FIRST_SYNC_AFTER_MS = 15_000;
const RETRY_FAILED_AFTER_MS = 10 * 60_000;
const REDEEM_TIMEOUT_MS = 20_000;
const SEEN_FILE = 'account-machines.json';

const seenFileSchema = z.object({ seen: z.array(z.string()) });

const redeemAnswerSchema = z.object({
  client: z.object({ id: z.string(), clientKind: z.string().nullable() }).passthrough(),
  clientToken: z.string().min(1),
});
const refusalSchema = z.object({ code: z.string() });

type AccountMachine = NonNullable<Awaited<ReturnType<OpenChamberAccountRuntime['machines']>>>[number];

export type AccountMachineState = 'connected' | 'connecting' | 'not-connected' | 'offline' | 'needs-keys' | 'failed' | 'removed' | 'no-route' | 'not-a-server';

export interface AccountMachineView {
  deviceId: string;
  instanceId: string | null;
  serverId: string | null;
  name: string;
  surface: AccountMachine['surface'];
  nodeId: string | null;
  state: AccountMachineState;
  error: string | null;
}

export interface AccountMachinesDependencies {
  hub: Pick<MachinesHubAccess, 'addNode' | 'knownNodes' | 'liveOfNode' | 'dataDir'>;
  account: () => Pick<OpenChamberAccountRuntime, 'lease' | 'machines' | 'connectGrant' | 'wake'>;
  keys: () => DeviceKeyAccess | null;
  isBlocked: () => boolean;
  autoConnect: boolean;
  now?: () => number;
  logger?: Pick<Console, 'warn' | 'info'>;
}

const routesOf = (machine: AccountMachine): NodeRoute[] => machine.routes.flatMap((route): NodeRoute[] => {
  if (route.kind === 'direct') return [{ kind: 'direct', url: route.url }];
  return [{ kind: 'relay', relayUrl: route.relayUrl, serverId: route.serverId, hostEncPubJwk: route.hostEncPubJwk }];
});

export function createAccountMachines({ hub, account, keys, isBlocked, autoConnect, now = Date.now, logger = console }: AccountMachinesDependencies) {
  const failures = new Map<string, { at: number; error: string }>();
  const connecting = new Set<string>();
  const instanceByServer = new Map<string, string>();
  let syncing: Promise<AccountMachineView[]> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const seenPath = path.join(hub.dataDir, SEEN_FILE);
  let seen: Set<string> | null = null;
  const readSeen = async () => {
    if (seen) return seen;
    const text = await fs.readFile(seenPath, 'utf8').catch(() => null);
    const parsed = text === null ? null : seenFileSchema.safeParse(parseJsonOrNull(text));
    if (parsed && !parsed.success) logger.warn(`[machine-work] ${SEEN_FILE} is unreadable, so removed account machines may connect again`);
    seen = new Set(parsed?.success ? parsed.data.seen : []);
    return seen;
  };
  const rememberSeen = async (serverIds: string[]) => {
    const current = await readSeen();
    const fresh = serverIds.filter((serverId) => !current.has(serverId));
    if (fresh.length === 0) return;
    for (const serverId of fresh) current.add(serverId);
    const temporary = `${seenPath}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify({ seen: [...current] }), { mode: 0o600 }).then(() => fs.rename(temporary, seenPath)).catch((error) => logger.warn(`[machine-work] could not save account machines: ${error instanceof Error ? error.message : error}`));
  };

  const ownerAccountId = () => account().lease()?.accountId ?? null;

  const enrolledOtherwise = async (serverId: string, renewNodeId?: string) => {
    const node = (await hub.knownNodes()).find((entry) => entry.serverId === serverId);
    if (renewNodeId && node?.id !== renewNodeId) return true;
    return node !== undefined && !(node.source === 'account' && hub.liveOfNode(node.id).reach === 'refused');
  };

  const obtainFor = (accountId: string, machine: AccountMachine, deviceKeys: DeviceKeyAccess, renewNodeId?: string) => async (connection: Parameters<ExternalEnrollRequest['obtain']>[0], route: NodeRoute, hubIdentity: Parameters<ExternalEnrollRequest['obtain']>[2]): Promise<ObtainedClient> => {
    if (!machine.instanceId) throw new NodeError('enroll_failed', 'This machine does not run OpenChamber as a server of the account');
    if (machine.serverId && await enrolledOtherwise(machine.serverId, renewNodeId)) throw new NodeError('already_added', 'The machine registration changed');
    const connected = await connectAsThisDevice(account(), deviceKeys, accountId, { instanceId: machine.instanceId, machineDeviceId: machine.id });
    if (connected.status !== 'ok') throw new NodeError('enroll_failed', connected.status === 'needs_enrolment' || connected.status === 'needs_setup' ? 'This computer does not hold the account keys yet' : `The account refused a connection (${connected.status})`);
    const answer = await sendToNode(connection, {
      method: 'POST',
      path: '/api/client-auth/account-grant/redeem',
      body: JSON.stringify({ grant: connected.grant, proof: connected.proof, clientKind: 'hub', hubServerId: hubIdentity.serverId, clientLabel: hubIdentity.label, usesRelay: route.kind === 'relay' }),
      timeoutMs: REDEEM_TIMEOUT_MS,
    });
    const redeemed = answer.status === 200 ? parseJsonAnswer(answer, redeemAnswerSchema) : null;
    if (!redeemed && answer.status === 403 && parseJsonAnswer(answer, refusalSchema)?.code === 'machine_access_off') {
      throw new NodeError('enroll_failed', 'This machine does not let your other machines use it. Turn it on there in Settings › Machines.');
    }
    if (!redeemed) throw new NodeError('enroll_failed', `The machine refused the account connection (${answer.status})`);
    return { clientId: redeemed.client.id, clientKind: redeemed.client.clientKind, token: redeemed.clientToken };
  };

  const viewOf = (machine: AccountMachine, nodeIdByServer: Map<string, string>, seenIds: Set<string>, deviceKeysReady: boolean): AccountMachineView => {
    const nodeId = machine.serverId ? nodeIdByServer.get(machine.serverId) ?? null : null;
    const failure = machine.serverId ? failures.get(machine.serverId) ?? null : null;
    const state: AccountMachineState = nodeId ? 'connected'
      : !machine.instanceId || !machine.serverId ? 'not-a-server'
        : connecting.has(machine.serverId) ? 'connecting'
          : seenIds.has(machine.serverId) ? 'removed'
            : !deviceKeysReady ? 'needs-keys'
              : machine.routes.length === 0 ? 'no-route'
              : failure ? 'failed'
                : !machine.online ? 'offline'
                  : autoConnect ? 'connecting' : 'not-connected';
    return {
      deviceId: machine.id, instanceId: machine.instanceId, serverId: machine.serverId, name: machine.name, surface: machine.surface,
      nodeId, state, error: state === 'failed' ? failure?.error ?? null : null,
    };
  };

  const connect = async (accountId: string, machine: AccountMachine, deviceKeys: DeviceKeyAccess, renewNodeId?: string) => {
    if (!machine.serverId) return;
    connecting.add(machine.serverId);
    try {
      const added = await hub.addNode({
        method: 'external', source: 'account', serverId: machine.serverId, label: machine.name,
        routes: routesOf(machine), obtain: obtainFor(accountId, machine, deviceKeys, renewNodeId),
      });
      failures.delete(machine.serverId);
      await rememberSeen([machine.serverId]);
      logger.info(`[machine-work] connected account machine ${machine.name}`);
      return added.node;
    } catch (error) {
      if (error instanceof NodeError && error.code === 'already_added') return;
      const message = error instanceof Error ? error.message : String(error);
      failures.set(machine.serverId, { at: now(), error: message });
      logger.warn(`[machine-work] could not connect account machine ${machine.name}: ${message}`);
      if (renewNodeId) throw error;
    } finally {
      connecting.delete(machine.serverId);
    }
  };

  const wakeIfAccountMachine = async (serverId: string) => {
    const instanceId = instanceByServer.get(serverId);
    if (!instanceId || !ownerAccountId()) return;
    await account().wake(instanceId);
  };

  const registryByServer = async () => new Map((await hub.knownNodes()).map((node) => [node.serverId, node]));

  const runSync = async (connectMissing: boolean, force: string | null): Promise<AccountMachineView[]> => {
    const accountId = ownerAccountId();
    const deviceKeys = keys();
    if (!accountId || isBlocked()) return [];
    const listed = await account().machines(accountId);
    if (!listed) return [];
    const members = deviceKeys ? await deviceKeys.members(accountId) : null;
    const machines = (await checkRoutes(members, listed))
      .filter((machine) => !machine.current && machine.surface !== 'mobile' && machine.surface !== 'browser')
      .map((machine) => ({ ...machine, routes: dialableRoutes(machine) }));
    for (const machine of machines) if (machine.serverId && machine.instanceId) instanceByServer.set(machine.serverId, machine.instanceId);
    const nodes = await registryByServer();
    await rememberSeen(machines.flatMap((machine) => (machine.serverId && nodes.has(machine.serverId) ? [machine.serverId] : [])));
    const seenIds = await readSeen();
    if (connectMissing && deviceKeys && members) {
      for (const machine of machines) {
        if (!machine.serverId || !machine.instanceId || machine.routes.length === 0 || connecting.has(machine.serverId)) continue;
        const node = nodes.get(machine.serverId);
        const forced = force === machine.serverId;
        if (!autoConnect && !forced) continue;
        const refusedAccountNode = node?.source === 'account' && hub.liveOfNode(node.id).reach === 'refused';
        if (node && !refusedAccountNode) continue;
        if (!node && seenIds.has(machine.serverId) && !forced) continue;
        const failure = failures.get(machine.serverId);
        if (!forced && (!machine.online || (failure && now() - failure.at < RETRY_FAILED_AFTER_MS))) continue;
        await connect(accountId, machine, deviceKeys);
      }
    }
    const refreshed = new Map([...(await registryByServer()).entries()].map(([serverId, node]) => [serverId, node.id]));
    return machines.map((machine) => viewOf(machine, refreshed, seenIds, members !== null));
  };

  const sync = (connectMissing = true) => {
    syncing ??= runSync(connectMissing, null).finally(() => { syncing = null; });
    return syncing;
  };

  const schedule = (ms: number) => {
    if (stopped) return;
    timer = setTimeout(() => {
      void sync().catch((error) => logger.warn(`[machine-work] account machines: ${error instanceof Error ? error.message : error}`)).finally(() => schedule(SYNC_EVERY_MS));
    }, ms);
    timer.unref?.();
  };

  return {
    start: () => { if (autoConnect) schedule(FIRST_SYNC_AFTER_MS); },
    wake: wakeIfAccountMachine,
    list: async () => {
      const views = await runSync(false, null);
      if (views.some((view) => view.state === 'connecting' && view.serverId && !connecting.has(view.serverId))) void sync(true).catch(() => undefined);
      return views;
    },
    connectNow: async (serverId: string) => {
      failures.delete(serverId);
      await syncing?.catch(() => undefined);
      return runSync(true, serverId);
    },
    renew: async (nodeId: string, serverId: string) => {
      await syncing?.catch(() => undefined);
      const accountId = ownerAccountId();
      const deviceKeys = keys();
      if (!accountId || !deviceKeys || isBlocked()) return null;
      const listed = await account().machines(accountId);
      if (!listed) return null;
      const candidates = listed.filter((machine) => machine.serverId === serverId && machine.instanceId
        && !machine.current && machine.surface !== 'mobile' && machine.surface !== 'browser');
      const members = await deviceKeys.members(accountId);
      const [device] = await checkRoutes(members, candidates);
      if (!device || !members || await enrolledOtherwise(serverId, nodeId)) return null;
      const routes = dialableRoutes(device);
      if (routes.length === 0) return null;
      return (await connect(accountId, { ...device, routes }, deviceKeys, nodeId)) ?? null;
    },
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
