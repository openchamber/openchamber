import { keepSignedRelayRoutes, type DeviceKeyAccess } from '@openchamber/account-core';
import { z } from 'zod';

import type { ExternalEnrollRequest, ObtainedClient } from '../nodes/enroll.js';
import { NodeError } from '../nodes/errors.js';
import type { NodeRoute } from '../nodes/registry.js';
import { parseJsonAnswer, sendToNode } from '../nodes/transport.js';
import type { MachinesHubAccess } from '../nodes/wiring.js';
import type { OpenChamberAccountRuntime } from '../openchamber-account/runtime.js';
import { connectAsThisDevice } from '../openchamber-account/routes.js';

const SYNC_EVERY_MS = 3 * 60_000;
const FIRST_SYNC_AFTER_MS = 15_000;
const RETRY_FAILED_AFTER_MS = 10 * 60_000;
const REDEEM_TIMEOUT_MS = 20_000;

const redeemAnswerSchema = z.object({
  client: z.object({ id: z.string(), clientKind: z.string().nullable() }).passthrough(),
  clientToken: z.string().min(1),
});

type AccountMachine = NonNullable<Awaited<ReturnType<OpenChamberAccountRuntime['machines']>>>[number];

export type AccountMachineState = 'connected' | 'connecting' | 'offline' | 'needs-keys' | 'failed' | 'not-a-server';

export interface AccountMachineView {
  deviceId: string;
  instanceId: string | null;
  serverId: string | null;
  name: string;
  surface: AccountMachine['surface'];
  online: boolean;
  nodeId: string | null;
  state: AccountMachineState;
  error: string | null;
}

export interface AccountMachinesDependencies {
  hub: Pick<MachinesHubAccess, 'addNode' | 'listNodes'>;
  account: () => Pick<OpenChamberAccountRuntime, 'lease' | 'machines' | 'connectGrant' | 'wake'>;
  keys: () => DeviceKeyAccess | null;
  isBlocked: () => boolean;
  now?: () => number;
  logger?: Pick<Console, 'warn' | 'info'>;
}

const routesOf = (machine: AccountMachine): NodeRoute[] => machine.routes.flatMap((route): NodeRoute[] => {
  if (route.kind === 'direct') return [{ kind: 'direct', url: route.url }];
  return [{ kind: 'relay', relayUrl: route.relayUrl, serverId: route.serverId, hostEncPubJwk: route.hostEncPubJwk }];
});

export function createAccountMachines({ hub, account, keys, isBlocked, now = Date.now, logger = console }: AccountMachinesDependencies) {
  const failures = new Map<string, { at: number; error: string }>();
  const connecting = new Set<string>();
  let syncing: Promise<AccountMachineView[]> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const ownerAccountId = () => account().lease()?.accountId ?? null;

  const obtainFor = (accountId: string, machine: AccountMachine, deviceKeys: DeviceKeyAccess) => async (connection: Parameters<ExternalEnrollRequest['obtain']>[0], route: NodeRoute, hubIdentity: Parameters<ExternalEnrollRequest['obtain']>[2]): Promise<ObtainedClient> => {
    if (!machine.instanceId) throw new NodeError('enroll_failed', 'This machine does not run OpenChamber as a server of the account');
    const connected = await connectAsThisDevice(account(), deviceKeys, accountId, { instanceId: machine.instanceId, machineDeviceId: machine.id });
    if (connected.status !== 'ok') throw new NodeError('enroll_failed', connected.status === 'needs_enrolment' || connected.status === 'needs_setup' ? 'This computer does not hold the account keys yet' : `The account refused a connection (${connected.status})`);
    const answer = await sendToNode(connection, {
      method: 'POST',
      path: '/api/client-auth/account-grant/redeem',
      body: JSON.stringify({ grant: connected.grant, proof: connected.proof, clientKind: 'hub', hubServerId: hubIdentity.serverId, clientLabel: hubIdentity.label, usesRelay: route.kind === 'relay' }),
      timeoutMs: REDEEM_TIMEOUT_MS,
    });
    const redeemed = answer.status === 200 ? parseJsonAnswer(answer, redeemAnswerSchema) : null;
    if (!redeemed) throw new NodeError('enroll_failed', `The machine refused the account connection (${answer.status})`);
    return { clientId: redeemed.client.id, clientKind: redeemed.client.clientKind, token: redeemed.clientToken };
  };

  const viewOf = (machine: AccountMachine, nodeIdByServer: Map<string, string>, deviceKeysReady: boolean): AccountMachineView => {
    const nodeId = machine.serverId ? nodeIdByServer.get(machine.serverId) ?? null : null;
    const failure = machine.serverId ? failures.get(machine.serverId) ?? null : null;
    const state: AccountMachineState = nodeId ? 'connected'
      : !machine.instanceId || !machine.serverId ? 'not-a-server'
        : machine.serverId && connecting.has(machine.serverId) ? 'connecting'
          : !deviceKeysReady ? 'needs-keys'
            : failure ? 'failed'
              : machine.online ? 'connecting' : 'offline';
    return {
      deviceId: machine.id, instanceId: machine.instanceId, serverId: machine.serverId, name: machine.name, surface: machine.surface,
      online: machine.online, nodeId, state, error: state === 'failed' ? failure?.error ?? null : null,
    };
  };

  const connect = async (accountId: string, machine: AccountMachine, deviceKeys: DeviceKeyAccess) => {
    if (!machine.serverId) return;
    connecting.add(machine.serverId);
    try {
      await hub.addNode({
        method: 'external', source: 'account', serverId: machine.serverId, label: machine.name,
        routes: routesOf(machine), obtain: obtainFor(accountId, machine, deviceKeys),
      });
      failures.delete(machine.serverId);
      logger.info(`[machine-work] connected account machine ${machine.name}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.set(machine.serverId, { at: now(), error: message });
      logger.warn(`[machine-work] could not connect account machine ${machine.name}: ${message}`);
    } finally {
      connecting.delete(machine.serverId);
    }
  };

  const instanceByServer = new Map<string, string>();
  const wakeIfAccountMachine = async (serverId: string) => {
    const instanceId = instanceByServer.get(serverId);
    if (!instanceId || !ownerAccountId()) return;
    await account().wake(instanceId);
  };

  const runSync = async (connectMissing: boolean, force: string | null): Promise<AccountMachineView[]> => {
    const accountId = ownerAccountId();
    const deviceKeys = keys();
    if (!accountId || isBlocked()) return [];
    const listed = await account().machines(accountId);
    if (!listed) return [];
    const members = deviceKeys ? await deviceKeys.members(accountId) : null;
    const machines = (await keepSignedRelayRoutes(members, listed)).filter((machine) => !machine.current);
    for (const machine of machines) if (machine.serverId && machine.instanceId) instanceByServer.set(machine.serverId, machine.instanceId);
    const nodes = await hub.listNodes();
    const nodeIdByServer = new Map(nodes.map((node) => [node.serverId, node.id]));
    if (connectMissing && deviceKeys && members) {
      for (const machine of machines) {
        if (!machine.serverId || !machine.instanceId || nodeIdByServer.has(machine.serverId) || connecting.has(machine.serverId)) continue;
        if (machine.surface === 'mobile' || machine.surface === 'browser' || machine.routes.length === 0) continue;
        const failure = failures.get(machine.serverId);
        if (force !== machine.serverId && (!machine.online || (failure && now() - failure.at < RETRY_FAILED_AFTER_MS))) continue;
        await connect(accountId, machine, deviceKeys);
      }
    }
    const refreshed = new Map((await hub.listNodes()).map((node) => [node.serverId, node.id]));
    return machines.filter((machine) => machine.surface !== 'mobile' && machine.surface !== 'browser').map((machine) => viewOf(machine, refreshed, members !== null));
  };

  const sync = (connectMissing = true, force: string | null = null) => {
    syncing ??= runSync(connectMissing, force).finally(() => { syncing = null; });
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
    start: () => schedule(FIRST_SYNC_AFTER_MS),
    wake: wakeIfAccountMachine,
    list: async () => {
      const views = await runSync(false, null);
      if (views.some((view) => view.state === 'connecting' && view.serverId && !connecting.has(view.serverId))) void sync(true).catch(() => undefined);
      return views;
    },
    connectNow: async (serverId: string) => {
      failures.delete(serverId);
      return sync(true, serverId);
    },
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
