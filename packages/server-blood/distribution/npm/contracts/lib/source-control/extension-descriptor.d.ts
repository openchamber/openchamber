import type { SourceControlContribution } from '@openchamber/sdk';
import type { ProviderDescriptor } from './provider-contract.js';
export declare function buildExtensionDescriptor({ guestId, contribution, guest }: {
    guestId: string;
    contribution: SourceControlContribution;
    guest: {
        name: string;
        version: string;
    };
}): Readonly<ProviderDescriptor & {
    extension: NonNullable<ProviderDescriptor['extension']>;
}>;
