import { trackerProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import { proxyGuestServiceRequest } from '../guests/service.js';
import { normalizeTrackerInstance } from './extension-sites.js';
import { z } from 'zod';
import type { TrackerProviderMethod } from '@openchamber/sdk';
import type { GuestRecord } from '../guests/contracts.js';
import type { createOutboundHandles } from '../source-control/outbound-handles.js';
import type { createTrackerAccounts, StoredTrackerAccount, TrackerCredential } from './extension-accounts.js';
import type { TrackerContribution } from './extension-descriptor.js';
import type { createTrackerOAuth } from './extension-oauth.js';
import type { Connected, TrackerAuthStatus, TrackerDescriptor, TrackerImplementation, TrackerListOptions, TrackerMappingRequest, TrackerPreferences, TrackerSessionStatusInput, TrackerSessionStatusResult } from './tracker-contract.js';
export { normalizeTrackerInstance };
export type TrackerGuest = GuestRecord & Required<Pick<GuestRecord, 'service' | 'tracker' | 'capabilityGrants'>>;
export type ProviderData = {
    [K in TrackerProviderMethod]: z.output<typeof schemas.data[K]>;
};
export type ExtensionTrackerOptions = {
    descriptor: TrackerDescriptor;
    guest: Pick<TrackerGuest, 'id' | 'name' | 'packageRoot' | 'service' | 'capabilityGrants'>;
    contribution: TrackerContribution;
    currentGuest: (guestId: string) => Promise<GuestRecord | null>;
    reconcile: () => void | Promise<void>;
    accounts: ReturnType<typeof createTrackerAccounts>;
    handles: ReturnType<typeof createOutboundHandles>;
    oauth: ReturnType<typeof createTrackerOAuth>;
    persistPath: string;
    proxy?: typeof proxyGuestServiceRequest | undefined;
    healthChanged?: () => void;
    now?: () => number;
    createId?: () => string;
    warn?: (...args: unknown[]) => void;
};
export declare const isTrackerGuest: (guest: GuestRecord | null | undefined) => guest is TrackerGuest;
export declare const TRACKER_READ_BACKSTOP_MS: number;
export declare function createExtensionTracker({ descriptor, guest, contribution, currentGuest, reconcile, accounts, handles, oauth, persistPath, proxy, healthChanged, now, createId, warn, }: ExtensionTrackerOptions): Readonly<{
    auth: Readonly<{
        status: ({ origin }?: {
            origin?: string | null;
        }) => Promise<TrackerAuthStatus>;
        start: ({ callbackOrigin, instance, accountId }?: Parameters<TrackerImplementation['auth']['start']>[0]) => Promise<{
            authorizationUrl: string;
            expiresIn: number;
            attempt: string;
        }>;
        cancel: ({ attempt }: {
            attempt: string;
        }) => {
            cancelled: boolean;
        };
        disconnect: () => Promise<{
            removed: boolean;
        }>;
        activate: (accountId: string) => Promise<TrackerAuthStatus | null>;
        connectToken: ({ instance, token, username, accountId }: Parameters<NonNullable<TrackerImplementation['auth']['connectToken']>>[0]) => Promise<{
            instance: string | null;
            accounts: (Omit<StoredTrackerAccount, "avatarUrl" | "credential" | "health" | "invalidReason" | "key" | "name" | "providerId" | "revision"> & {
                id: string;
                method: TrackerCredential['kind'];
                name?: string;
                avatarUrl?: string;
                invalidReason?: string;
                health?: {
                    state: "needs-attention";
                    reason: string;
                    checkedAt: number;
                };
            })[];
            activeAccountId: string | null;
            hasClient: boolean;
            clients: string[];
        }>;
        setOAuthClient: ({ instance, clientId, clientSecret }: Parameters<NonNullable<TrackerImplementation['auth']['setOAuthClient']>>[0]) => Promise<{
            instance: string | null;
            accounts: (Omit<StoredTrackerAccount, "avatarUrl" | "credential" | "health" | "invalidReason" | "key" | "name" | "providerId" | "revision"> & {
                id: string;
                method: TrackerCredential['kind'];
                name?: string;
                avatarUrl?: string;
                invalidReason?: string;
                health?: {
                    state: "needs-attention";
                    reason: string;
                    checkedAt: number;
                };
            })[];
            activeAccountId: string | null;
            hasClient: boolean;
            clients: string[];
        }>;
        completeAuthorization: ({ code, state, error, errorDescription }: Parameters<NonNullable<TrackerImplementation['auth']['completeAuthorization']>>[0]) => Promise<{
            instance: string | null;
            accounts: (Omit<StoredTrackerAccount, "avatarUrl" | "credential" | "health" | "invalidReason" | "key" | "name" | "providerId" | "revision"> & {
                id: string;
                method: TrackerCredential['kind'];
                name?: string;
                avatarUrl?: string;
                invalidReason?: string;
                health?: {
                    state: "needs-attention";
                    reason: string;
                    checkedAt: number;
                };
            })[];
            activeAccountId: string | null;
            hasClient: boolean;
            clients: string[];
        }>;
    }>;
    list: ({ query, cursor, state, people, priority, containerId, savedFilter, account: expectedAccount, instance }?: TrackerListOptions) => Promise<{
        connected: false;
    } | ({
        connected: true;
    } & {
        items: any;
        cursor: any;
        hasMore: any;
    })>;
    get: (itemId: string, instance?: string | null) => Promise<Connected<{
        item: any;
    }>>;
    states: (containerId: string, instance?: string | null) => Promise<any>;
    filters: ({ account }?: {
        account?: string | null;
    }) => Promise<any>;
    updateState: ({ id: itemId, stateId, instance }: {
        id: string;
        stateId: string;
        instance?: string | null;
    }) => Promise<Connected<{
        item: any;
    }>>;
    comments: Readonly<{
        create: ({ identifier, body, account: expectedAccount, instance }: {
            identifier: string;
            body: string;
            account?: string | null;
            instance?: string | null;
        }) => Promise<any>;
    }>;
    liveSummaries: (identifiers: string[], instance?: string | null) => Promise<{
        connected: boolean;
        items?: undefined;
    } | {
        connected: boolean;
        items: any;
    }>;
    matchUrl: (value: string) => {
        identifier: string;
        instance: string;
    } | null;
    mapping: Readonly<{
        get: () => Promise<{
            connected: boolean;
            defaultProjectPath?: undefined;
            containers?: undefined;
        } | {
            connected: boolean;
            defaultProjectPath: string | null;
            containers: any;
        }>;
        set: (input: TrackerMappingRequest) => Promise<{
            connected: boolean;
            defaultProjectPath?: undefined;
            containers?: undefined;
        } | {
            connected: boolean;
            defaultProjectPath: string | null;
            containers: any;
        }>;
    }>;
    preferences: Readonly<{
        get: () => Promise<{
            sessionComments: boolean;
        }>;
        set: ({ sessionComments }: TrackerPreferences) => Promise<{
            sessionComments: boolean;
        }>;
    }>;
    sessionStatus: Readonly<{
        post: (input: TrackerSessionStatusInput) => Promise<TrackerSessionStatusResult>;
        createRuntime: () => {
            processPayload: (payload: import("./tracker-contract.js").TrackerRuntimeEvent) => void;
            stop: () => void;
        };
    }>;
    dispose: () => void;
}>;
