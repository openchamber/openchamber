import { connectProofSchema, type ConnectProof } from '@openchamber/account-core';
import { z } from 'zod';

const publicJwkSchema = z.object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string(), y: z.string() });

const machineRouteSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), label: z.literal('lan'), url: z.string().url(), sig: z.string().nullable().catch(null) }),
  z.object({ kind: z.literal('relay'), relayUrl: z.string().url(), serverId: z.string().min(1), hostEncPubJwk: publicJwkSchema, sig: z.string().nullable().catch(null) }),
]);

export const accountMachineSchema = z.object({
  source: z.literal('account'),
  id: z.string().min(1),
  instanceId: z.string().nullable(),
  serverId: z.string().nullable(),
  name: z.string(),
  surface: z.enum(['desktop', 'server', 'mobile', 'browser']),
  platform: z.string().nullable(),
  version: z.string().nullable(),
  online: z.boolean(),
  lastSeenAt: z.number().nullable(),
  relay: z.enum(['connected', 'claimed', 'none']),
  current: z.boolean(),
  routes: z.array(machineRouteSchema),
  routeCheck: z.enum(['none', 'unchecked', 'verified', 'refused']).catch('none'),
});

export type AccountMachine = z.infer<typeof accountMachineSchema>;
export type AccountMachineRoute = z.infer<typeof machineRouteSchema>;

export const machinesAnswerSchema = z.object({ machines: z.array(accountMachineSchema) });

export type MachineGrant = { grant: string; proof: ConnectProof };

export type MachineTarget = { instanceId: string; machineDeviceId: string };

export type ConnectGrantResult =
  | ({ status: 'ok'; expiresIn: number } & MachineGrant)
  | { status: 'rejected'; code: string; approvalUrl: string | null }
  | { status: 'not_signed_in' | 'needs_setup' | 'needs_enrolment' };

export const connectGrantResultSchema: z.ZodType<ConnectGrantResult> = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), grant: z.string().startsWith('oc_grant_'), expiresIn: z.number(), proof: connectProofSchema }),
  z.object({ status: z.literal('rejected'), code: z.string(), approvalUrl: z.string().url().nullable() }),
  z.object({ status: z.enum(['not_signed_in', 'needs_setup', 'needs_enrolment']) }),
]);

export const isConnectable = (machine: AccountMachine): boolean =>
  machine.instanceId !== null && machine.serverId !== null && !machine.current && machine.routes.length > 0;

const ONLINE_WINDOW_SEC = 15 * 60;

const apiInstanceSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  online: z.boolean(),
  lastSeenAt: z.number(),
  version: z.string().nullable().catch(null),
  platform: z.string().nullable().catch(null),
  relayServerId: z.string().nullable().catch(null),
  endpoints: z.object({
    lanUrl: z.string().url().optional().catch(undefined),
    lanSig: z.string().optional().catch(undefined),
    tunnelUrl: z.string().url().optional().catch(undefined),
    relay: z.boolean().optional().catch(undefined),
    relayRoute: z.object({ relayUrl: z.string().url(), hostEncPubJwk: publicJwkSchema, sig: z.string().nullable().catch(null) }).optional().catch(undefined),
  }).catch({}),
  deviceId: z.string(),
});

const apiDeviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().nullable(),
  kind: z.string(),
  platform: z.string().nullable().catch(null),
  model: z.string().nullable().catch(null),
  appVersion: z.string().nullable().catch(null),
  lastSeenAt: z.number().nullable().catch(null),
});

export const apiInstancesSchema = z.object({ instances: z.array(apiInstanceSchema) });
export const apiDevicesSchema = z.object({ devices: z.array(apiDeviceSchema) });

const surfaceOf = (kind: string): AccountMachine['surface'] => {
  if (kind === 'desktop' || kind === 'mobile' || kind === 'browser') return kind;
  return 'server';
};

export const toAccountMachines = (
  instances: z.infer<typeof apiInstancesSchema>['instances'],
  devices: z.infer<typeof apiDevicesSchema>['devices'],
  selfDeviceId: string,
): AccountMachine[] => {
  const nowSec = Math.floor(Date.now() / 1000);
  const byDevice = new Map(instances.map((instance) => [instance.deviceId, instance]));
  return devices.map((device): AccountMachine => {
    const instance = byDevice.get(device.id) ?? null;
    const lastSeenAt = instance?.lastSeenAt ?? device.lastSeenAt;
    const routes: AccountMachineRoute[] = [];
    if (instance?.endpoints.lanUrl) routes.push({ kind: 'direct', label: 'lan', url: instance.endpoints.lanUrl, sig: instance.endpoints.lanSig ?? null });
    if (instance?.endpoints.relayRoute && instance.relayServerId) {
      routes.push({ kind: 'relay', relayUrl: instance.endpoints.relayRoute.relayUrl, serverId: instance.relayServerId, hostEncPubJwk: instance.endpoints.relayRoute.hostEncPubJwk, sig: instance.endpoints.relayRoute.sig });
    }
    return {
      source: 'account',
      id: device.id,
      instanceId: instance?.id ?? null,
      serverId: instance?.relayServerId ?? null,
      name: instance?.name ?? device.name ?? device.model ?? device.platform ?? device.kind,
      surface: surfaceOf(device.kind),
      platform: instance?.platform ?? device.platform,
      version: instance?.version ?? device.appVersion,
      online: instance ? instance.online : lastSeenAt !== null && nowSec - lastSeenAt < ONLINE_WINDOW_SEC,
      lastSeenAt,
      relay: instance?.endpoints.relay ? 'connected' : instance?.relayServerId ? 'claimed' : 'none',
      current: device.id === selfDeviceId,
      routes,
      routeCheck: 'none',
    };
  }).sort((a, b) => Number(b.instanceId !== null) - Number(a.instanceId !== null) || Number(b.online) - Number(a.online) || (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));
};

export const machineRefusalCodeSchema = z.enum(['machine_not_enrolled', 'device_not_member', 'bad_proof']);
export type MachineRefusal = z.infer<typeof machineRefusalCodeSchema>;

const machineRefusalSchema = z.object({ error: z.literal('device_proof_refused'), code: machineRefusalCodeSchema });

export const machineRefusalOf = (body: unknown): MachineRefusal | null => machineRefusalSchema.safeParse(body).data?.code ?? null;

export type MachineConnectOutcome = 'connected' | 'unreachable' | 'rejected' | MachineRefusal;
