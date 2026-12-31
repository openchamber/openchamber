import type { AccountIdentity, ProviderDescriptor, ConnectedAccount } from '../source-control/provider-contract.js';
export interface ProvisioningProfile {
    id: string;
    userName: string;
    userEmail: string;
    name?: unknown;
    account?: unknown;
}
export interface ProvisioningProfileInput extends ProvisioningProfile {
    account: Partial<AccountIdentity>;
    transport: 'account';
    color: string;
    icon: string;
}
export interface AccountProvisioningInput {
    account?: Partial<AccountIdentity> | null;
    user?: Partial<ConnectedAccount['user']> | null;
}
export interface GitIdentityProvisioningOptions {
    store: {
        getProfiles(): ProvisioningProfile[];
        createProfile(profile: ProvisioningProfileInput): ProvisioningProfile;
        updateProfile(id: string, updates: ProvisioningProfile): ProvisioningProfile;
    };
    describeProvider?: (provider: string) => ProviderDescriptor | null | undefined;
    now?: () => number;
    randomId?: () => string;
}
export declare function createGitIdentityProvisioning({ store, describeProvider, now, randomId, }: GitIdentityProvisioningOptions): Readonly<{
    ensureAccountIdentity: ({ account, user }: AccountProvisioningInput) => ProvisioningProfile | null;
    backfillAccountIdentities: (accounts: AccountProvisioningInput[] | null | undefined) => void;
    repointAccountIdentities: ({ from, to }: {
        from: AccountIdentity;
        to: AccountIdentity;
    }) => ProvisioningProfile[];
}>;
