import { requestedGuestCapabilities } from '@openchamber/sdk';
import { proxyGuestServiceRequest } from '../guests/service.js';
import type { GuestCapability, ServiceContribution } from '@openchamber/sdk';
import type { BrowserControlOptions, BrowserControlParameters, createBrowserControlBroker } from './broker.js';
export type BrowserProviderGuest = Parameters<typeof requestedGuestCapabilities>[0] & {
    id: string;
    name: string;
    packageRoot: string;
    enabled?: boolean;
    capabilityGrants: GuestCapability[];
};
export interface BrowserProviderReset {
    guestId: string;
    guestName: string;
}
export interface BrowserControlRouterOptions {
    broker: Pick<ReturnType<typeof createBrowserControlBroker>, 'request'>;
    readSettings: () => Promise<{
        browserProvider?: unknown;
    } | null>;
    persistSettings: (changes: {
        browserProvider: string;
    }) => void;
    findGuest: (id: string) => Promise<BrowserProviderGuest | null>;
    persistPath: string;
    emitProviderReset: (event: BrowserProviderReset) => void;
    createId: () => string;
    proxyServiceRequest?: typeof proxyGuestServiceRequest;
    surfaceControl?: {
        userControls: (guestId: string) => boolean;
        noteAgentActivity: (guestId: string) => void;
    };
}
export declare const isBrowserProviderGuest: (guest: BrowserProviderGuest | null) => guest is BrowserProviderGuest & {
    service: ServiceContribution;
};
export declare const createBrowserControlRouter: ({ broker, readSettings, persistSettings, findGuest, persistPath, emitProviderReset, createId, proxyServiceRequest, surfaceControl, }: BrowserControlRouterOptions) => {
    request(action: string, parameters?: BrowserControlParameters, options?: BrowserControlOptions): Promise<any>;
    handleGuestDeactivated({ guestId, guestName }: BrowserProviderReset): Promise<boolean>;
};
