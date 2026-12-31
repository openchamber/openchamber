import { type ConnectProof } from '../../vendor/account-core/index.js';
import type { ClientInput, CreatedClient } from './contracts.js';
type AccountAccess = 'owner' | 'shared' | 'member' | 'viewer';
export type VerifyAccountGrantResult = {
    status: 'ok';
    account: {
        id: string;
        email: string;
        name: string;
    };
    device: {
        id: string;
        name: string | null;
        kind: string;
        platform: string | null;
    };
    access: AccountAccess;
} | {
    status: 'not_signed_in';
} | {
    status: 'rejected';
    reason: string;
} | {
    status: 'refused';
    code: ProofRefusal;
} | {
    status: 'unreachable';
};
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
type AccountGrantRedemption = {
    status: 'ok';
    created: CreatedClient;
} | {
    status: 'refused';
    code: ProofRefusal;
} | {
    status: 'invalid_grant' | 'not_signed_in' | 'rejected' | 'unreachable' | 'no_access' | 'machine_access_off';
};
interface AccountGrantRedeemerDependencies {
    createClient: (input: ClientInput) => Promise<CreatedClient>;
    verifyAccountGrant?: VerifyAccountGrant | undefined;
    refusesClientKind?: ((kind: string) => boolean) | undefined;
    accountHubsAllowed?: (() => boolean) | undefined;
}
export declare const createAccountGrantRedeemer: ({ createClient, verifyAccountGrant, refusesClientKind, accountHubsAllowed }: AccountGrantRedeemerDependencies) => (input: AccountGrantRedemptionInput) => Promise<AccountGrantRedemption>;
export {};
