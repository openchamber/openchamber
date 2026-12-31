import { buildExtensionDescriptor } from './extension-descriptor.js';
import type { GuestRecord } from '../guests/contracts.js';
import type { createSourceControlAuthStore } from './auth-storage.js';
export type SourceControlProviderGuest = GuestRecord & {
    service: NonNullable<GuestRecord['service']>;
    sourceControl: NonNullable<GuestRecord['sourceControl']>;
};
export interface ExtensionProvidersOptions {
    listGuests(): Promise<GuestRecord[]>;
    register(input: {
        descriptor: ReturnType<typeof buildExtensionDescriptor>;
        guest: SourceControlProviderGuest;
    }): void;
    unregister(id: string): void;
    dropSection: ReturnType<typeof createSourceControlAuthStore>['dropSection'];
    emitChanged(): void;
}
export declare const isSourceControlProviderGuest: (guest: GuestRecord | null | undefined) => guest is SourceControlProviderGuest;
export declare function createExtensionProviders({ listGuests, register, unregister, dropSection, emitChanged }: ExtensionProvidersOptions): Readonly<{
    reconcile: () => Promise<void>;
    deactivated: ({ guestId, removed }: {
        guestId: string;
        removed?: boolean;
    }) => Promise<void>;
}>;
