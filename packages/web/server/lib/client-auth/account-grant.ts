import { connectProofSchema, type ConnectProof } from '@openchamber/account-core';

import type { ClientInput, CreatedClient } from './contracts.js';
import { isString } from './inputs.js';
import { HUB_CLIENT_KIND, isPersonAccountDeviceKind, resolveClientDedupeKey } from './hub-clients.js';
import { normalizePairingClientKind } from './pairing.js';

const GRANT_PREFIX = 'oc_grant_';
const MAX_GRANT_LENGTH = 128;
const DEFAULT_LABEL = 'Account device';

type AccountAccess = 'owner' | 'shared' | 'member' | 'viewer';

export type VerifyAccountGrantResult =
  | {
    status: 'ok';
    account: { id: string; email: string; name: string };
    device: { id: string; name: string | null; kind: string; platform: string | null };
    access: AccountAccess;
  }
  | { status: 'not_signed_in' }
  | { status: 'rejected'; reason: string }
  | { status: 'refused'; code: ProofRefusal }
  | { status: 'unreachable' };

export type ProofRefusal = 'machine_not_enrolled' | 'device_not_member' | 'bad_proof';

export type VerifyAccountGrant = (grant: string, proof: ConnectProof | null) => Promise<VerifyAccountGrantResult>;

export interface AccountGrantRedemptionInput {
  grant?: unknown;
  clientLabel?: unknown;
  clientKind?: unknown;
  deviceName?: unknown;
  devicePlatform?: unknown;
  deviceModel?: unknown;
  appVersion?: unknown;
  usesRelay?: unknown;
  dedupeKey?: unknown;
  hubServerId?: unknown;
  proof?: unknown;
}

type AccountGrantRedemption =
  | { status: 'ok'; created: CreatedClient }
  | { status: 'refused'; code: ProofRefusal }
  | { status: 'invalid_grant' | 'not_signed_in' | 'rejected' | 'unreachable' | 'no_access' | 'machine_access_off' };

interface AccountGrantRedeemerDependencies {
  createClient: (input: ClientInput) => Promise<CreatedClient>;
  verifyAccountGrant?: VerifyAccountGrant | undefined;
  refusesClientKind?: ((kind: string) => boolean) | undefined;
  accountHubsAllowed?: (() => boolean) | undefined;
}

const isAccountGrant = (value: unknown): value is string => isString(value)
  && value.startsWith(GRANT_PREFIX)
  && value.length > GRANT_PREFIX.length
  && value.length <= MAX_GRANT_LENGTH;

const firstText = (...values: unknown[]) => {
  for (const value of values) {
    if (isString(value) && value.trim().length > 0) return value.trim();
  }
  return null;
};

const notSignedIn: VerifyAccountGrant = async () => ({ status: 'not_signed_in' });

export const createAccountGrantRedeemer = ({ createClient, verifyAccountGrant = notSignedIn, refusesClientKind = () => false, accountHubsAllowed = () => true }: AccountGrantRedeemerDependencies) =>
  async (input: AccountGrantRedemptionInput): Promise<AccountGrantRedemption> => {
    if (!isAccountGrant(input.grant)) return { status: 'invalid_grant' };
    const askedKind = firstText(input.clientKind);
    if (askedKind && refusesClientKind(askedKind)) return { status: 'no_access' };
    if (askedKind === HUB_CLIENT_KIND && !accountHubsAllowed()) return { status: 'machine_access_off' };
    const dedupe = resolveClientDedupeKey({ clientKind: askedKind, dedupeKey: firstText(input.dedupeKey), hubServerId: firstText(input.hubServerId) });
    if (!dedupe.ok) return { status: 'invalid_grant' };
    const proof = connectProofSchema.safeParse(input.proof);
    const verified = await verifyAccountGrant(input.grant, proof.success ? proof.data : null)
      .catch((): VerifyAccountGrantResult => ({ status: 'unreachable' }));
    if (verified.status === 'refused') return verified;
    if (verified.status !== 'ok') return { status: verified.status };
    if (verified.access !== 'owner') return { status: 'no_access' };

    const { account, device } = verified;
    if (!isPersonAccountDeviceKind(device.kind) && !accountHubsAllowed()) return { status: 'machine_access_off' };
    const created = await createClient({
      fallbackLabel: firstText(input.clientLabel, input.deviceName, device.name) ?? DEFAULT_LABEL,
      clientKind: normalizePairingClientKind(firstText(input.clientKind)) ?? normalizePairingClientKind(device.kind) ?? 'mobile',
      dedupeKey: dedupe.dedupeKey ?? `account:${account.id}:${device.id}`,
      authMethod: 'account-grant',
      deviceName: firstText(input.deviceName, device.name),
      devicePlatform: firstText(input.devicePlatform, device.platform),
      deviceModel: input.deviceModel,
      appVersion: input.appVersion,
      usesRelay: input.usesRelay === true,
      accountId: account.id,
      accountDeviceId: device.id,
      accountDeviceKind: device.kind,
      proofDeviceId: device.id,
    });
    return { status: 'ok', created };
  };
