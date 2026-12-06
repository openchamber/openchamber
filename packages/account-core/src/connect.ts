import { z } from 'zod';

import { aad, fromBase64Url, randomBytes, toBase64Url } from './bytes.ts';
import { ecdsaVerify } from './device-keys.ts';
import { base64UrlBytesSchema } from './json.ts';
import { LABEL, sha256 } from './kdf.ts';
import type { AccountKeysRuntime, AccountMembers } from './keys/runtime.ts';

export const CONNECT_PROOF_MAX_SKEW_MS = 5 * 60_000;
const CONNECT_NONCE_BYTES = 16;

export const connectProofSchema = z.object({
  deviceId: z.string().min(1).max(64),
  nonce: base64UrlBytesSchema(CONNECT_NONCE_BYTES),
  at: z.number().int().min(0),
  sig: base64UrlBytesSchema(64),
});
export type ConnectProof = z.infer<typeof connectProofSchema>;

export type MemberSet = Pick<AccountMembers, 'keyspace' | 'incarnation' | 'devices'>;
export type MessageSigner = (message: Uint8Array) => Promise<Uint8Array | null>;

export type ConnectTarget = { grant: string; instanceId: string; machineDeviceId: string };

export type ConnectProofFields = ConnectTarget & { keyspace: string; incarnation: string; requesterDeviceId: string; nonce: string; at: number };

export const connectProofMessage = (fields: ConnectProofFields): Promise<Uint8Array> =>
  sha256(aad(`${LABEL} connect`, fields.keyspace, fields.incarnation, fields.grant, fields.instanceId, fields.machineDeviceId,
    fields.requesterDeviceId, fields.nonce, String(fields.at)));

export const buildConnectProof = async (input: ConnectTarget & {
  members: MemberSet & { deviceId: string }; sign: MessageSigner; now: number;
}): Promise<ConnectProof | null> => {
  const nonce = toBase64Url(randomBytes(CONNECT_NONCE_BYTES));
  const message = await connectProofMessage({
    keyspace: input.members.keyspace, incarnation: input.members.incarnation, grant: input.grant, instanceId: input.instanceId,
    machineDeviceId: input.machineDeviceId, requesterDeviceId: input.members.deviceId, nonce, at: input.now,
  });
  const sig = await input.sign(message);
  return sig ? { deviceId: input.members.deviceId, nonce, at: input.now, sig: toBase64Url(sig) } : null;
};

export type ConnectProofRefusal = 'not_member' | 'revoked' | 'bad_signature' | 'stale' | 'replayed';

const verifiesWith = async (signPub: string, sig: string, message: Uint8Array): Promise<boolean> => {
  try {
    return await ecdsaVerify(fromBase64Url(signPub), fromBase64Url(sig), message);
  } catch {
    return false;
  }
};

type ProofCheck = { ok: true } | { ok: false; reason: ConnectProofRefusal };

const liveMember = (members: MemberSet, deviceId: string): { ok: true; signPub: string } | { ok: false; reason: ConnectProofRefusal } => {
  const device = members.devices.find((entry) => entry.id === deviceId);
  if (!device) return { ok: false, reason: 'not_member' };
  return device.revoked ? { ok: false, reason: 'revoked' } : { ok: true, signPub: device.signPub };
};

export const verifyConnectProof = async (input: ConnectTarget & {
  members: MemberSet; proof: ConnectProof; now: number; seenNonce: (deviceId: string, nonce: string) => boolean;
}): Promise<ProofCheck> => {
  const { members, proof } = input;
  const member = liveMember(members, proof.deviceId);
  if (!member.ok) return member;
  if (Math.abs(input.now - proof.at) > CONNECT_PROOF_MAX_SKEW_MS) return { ok: false, reason: 'stale' };
  const message = await connectProofMessage({
    keyspace: members.keyspace, incarnation: members.incarnation, grant: input.grant, instanceId: input.instanceId,
    machineDeviceId: input.machineDeviceId, requesterDeviceId: proof.deviceId, nonce: proof.nonce, at: proof.at,
  });
  if (!await verifiesWith(member.signPub, proof.sig, message)) return { ok: false, reason: 'bad_signature' };
  if (input.seenNonce(proof.deviceId, proof.nonce)) return { ok: false, reason: 'replayed' };
  return { ok: true };
};

export const BROWSER_LOGIN_CHALLENGE_BYTES = 32;

export type BrowserLoginFields = { keyspace: string; incarnation: string; instanceId: string; browserDeviceId: string; challenge: string; at: number };

export const browserLoginMessage = (fields: BrowserLoginFields): Promise<Uint8Array> =>
  sha256(aad(`${LABEL} browser login`, fields.keyspace, fields.incarnation, fields.instanceId, fields.browserDeviceId, fields.challenge, String(fields.at)));

export const newBrowserLoginChallenge = (): string => toBase64Url(randomBytes(BROWSER_LOGIN_CHALLENGE_BYTES));

export type BrowserLoginRefusal = 'not_member' | 'revoked' | 'other_key' | 'bad_signature' | 'stale';

export const verifyBrowserLogin = async (input: {
  members: MemberSet; instanceId: string; browserDeviceId: string; signPub: string; challenge: string; at: number; sig: string; now: number;
}): Promise<{ ok: true } | { ok: false; reason: BrowserLoginRefusal }> => {
  const member = liveMember(input.members, input.browserDeviceId);
  if (!member.ok) return { ok: false, reason: member.reason === 'revoked' ? 'revoked' : 'not_member' };
  if (member.signPub !== input.signPub) return { ok: false, reason: 'other_key' };
  if (Math.abs(input.now - input.at) > CONNECT_PROOF_MAX_SKEW_MS) return { ok: false, reason: 'stale' };
  const message = await browserLoginMessage({
    keyspace: input.members.keyspace, incarnation: input.members.incarnation, instanceId: input.instanceId,
    browserDeviceId: input.browserDeviceId, challenge: input.challenge, at: input.at,
  });
  return await verifiesWith(member.signPub, input.sig, message) ? { ok: true } : { ok: false, reason: 'bad_signature' };
};

export type RelayRouteJwk = { kty: string; crv: string; x: string; y: string };

export type RelayRouteFields = {
  keyspace: string; incarnation: string; instanceId: string; machineDeviceId: string; serverId: string; relayUrl: string; hostEncPubJwk: RelayRouteJwk;
};

export const relayRouteMessage = (fields: RelayRouteFields): Promise<Uint8Array> => {
  const { kty, crv, x, y } = fields.hostEncPubJwk;
  return sha256(aad(`${LABEL} relay route`, fields.keyspace, fields.incarnation, fields.instanceId, fields.machineDeviceId, fields.serverId,
    fields.relayUrl, JSON.stringify({ kty, crv, x, y })));
};

export const signRelayRoute = async (sign: MessageSigner, fields: RelayRouteFields): Promise<string | null> => {
  const sig = await sign(await relayRouteMessage(fields));
  return sig ? toBase64Url(sig) : null;
};

export const verifyRelayRoute = async (input: {
  members: MemberSet; sig: string; route: Omit<RelayRouteFields, 'keyspace' | 'incarnation'>;
}): Promise<boolean> => {
  const member = liveMember(input.members, input.route.machineDeviceId);
  if (!member.ok) return false;
  const message = await relayRouteMessage({ ...input.route, keyspace: input.members.keyspace, incarnation: input.members.incarnation });
  return verifiesWith(member.signPub, input.sig, message);
};

export type DirectRouteFields = { keyspace: string; incarnation: string; instanceId: string; machineDeviceId: string; url: string };

export const directRouteMessage = (fields: DirectRouteFields): Promise<Uint8Array> =>
  sha256(aad(`${LABEL} direct route`, fields.keyspace, fields.incarnation, fields.instanceId, fields.machineDeviceId, fields.url));

export const signDirectRoute = async (sign: MessageSigner, fields: DirectRouteFields): Promise<string | null> => {
  const sig = await sign(await directRouteMessage(fields));
  return sig ? toBase64Url(sig) : null;
};

export const verifyDirectRoute = async (input: {
  members: MemberSet; sig: string; route: Omit<DirectRouteFields, 'keyspace' | 'incarnation'>;
}): Promise<boolean> => {
  const member = liveMember(input.members, input.route.machineDeviceId);
  if (!member.ok) return false;
  const message = await directRouteMessage({ ...input.route, keyspace: input.members.keyspace, incarnation: input.members.incarnation });
  return verifiesWith(member.signPub, input.sig, message);
};

export type ListedRelayRoute = { relayUrl: string; serverId: string; hostEncPubJwk: RelayRouteJwk; sig: string | null };

const listedRelayRouteHolds = async (members: MemberSet | null, machine: { id: string; instanceId: string | null }, route: ListedRelayRoute): Promise<boolean> => {
  if (!members || !route.sig || !machine.instanceId) return false;
  return verifyRelayRoute({
    members, sig: route.sig,
    route: { instanceId: machine.instanceId, machineDeviceId: machine.id, serverId: route.serverId, relayUrl: route.relayUrl, hostEncPubJwk: route.hostEncPubJwk },
  });
};

type ListedDirectRoute = { url: string; sig?: string | null };

type ListedRoute = ({ kind: 'direct' } & ListedDirectRoute) | ({ kind: 'relay' } & ListedRelayRoute);

export type RouteCheck = 'none' | 'unchecked' | 'verified' | 'refused';

type RouteVerdict = 'holds' | 'unsigned' | 'refused';

const directRouteVerdict = async (members: MemberSet, machine: { id: string; instanceId: string | null }, route: ListedDirectRoute): Promise<RouteVerdict> => {
  if (!route.sig) return 'unsigned';
  if (!machine.instanceId) return 'refused';
  const holds = await verifyDirectRoute({ members, sig: route.sig, route: { instanceId: machine.instanceId, machineDeviceId: machine.id, url: route.url } });
  return holds ? 'holds' : 'refused';
};

const routeVerdict = async (members: MemberSet, machine: { id: string; instanceId: string | null }, route: ListedRoute): Promise<RouteVerdict> => {
  if (route.kind === 'direct') return directRouteVerdict(members, machine, route);
  return await listedRelayRouteHolds(members, machine, route) ? 'holds' : 'refused';
};

export const checkRoutes = async <R extends ListedRoute, M extends { id: string; instanceId: string | null; routes: R[] }>(
  members: MemberSet | null, machines: M[],
): Promise<(M & { routeCheck: RouteCheck })[]> => Promise.all(machines.map(async (machine) => {
  if (machine.routes.length === 0) return { ...machine, routeCheck: 'none' as const };
  if (!members) return { ...machine, routeCheck: 'unchecked' as const };
  const verdicts = await Promise.all(machine.routes.map((route) => routeVerdict(members, machine, route)));
  const routeCheck: RouteCheck = verdicts.includes('refused') ? 'refused' : verdicts.includes('holds') ? 'verified' : 'none';
  return { ...machine, routes: machine.routes.filter((_route, index) => verdicts[index] === 'holds'), routeCheck };
}));

export const dialableRoutes = <R>(machine: { routes: R[]; routeCheck: RouteCheck }): R[] =>
  (machine.routeCheck === 'unchecked' ? [] : machine.routes);

export type DeviceKeyAccess = Pick<AccountKeysRuntime, 'members' | 'sign' | 'status'>;

export type ConnectReadiness =
  | { status: 'ready'; prove: (grant: string) => Promise<ConnectProof | null> }
  | { status: 'needs_setup' | 'needs_enrolment' };

export const connectReadiness = async (keys: DeviceKeyAccess, accountId: string, target: Omit<ConnectTarget, 'grant'>, now: () => number): Promise<ConnectReadiness> => {
  const members = await keys.members(accountId);
  if (!members) return { status: keys.status().find((entry) => entry.accountId === accountId)?.keys === 'needs-setup' ? 'needs_setup' : 'needs_enrolment' };
  return {
    status: 'ready',
    prove: (grant) => buildConnectProof({ ...target, grant, members, sign: (message) => keys.sign(accountId, message), now: now() }),
  };
};
