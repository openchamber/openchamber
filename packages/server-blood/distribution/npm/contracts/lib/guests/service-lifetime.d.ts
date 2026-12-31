import type { GuestRecord } from './contracts.js';
import type { GuestServiceRequest } from './service.js';
type LifetimeOptions = {
    listGuests: () => Promise<GuestRecord[]>;
    proxyServiceRequest: (params: GuestServiceRequest & {
        responseMax: number;
    }) => Promise<{
        status: number;
        body: string;
    }>;
    holdService: (guestId: string) => () => void;
    serviceStatus: (guestId: string) => string;
    persistPath: string;
    createId?: () => string;
    warn?: (...args: unknown[]) => void;
};
export declare const createServiceLifetime: ({ listGuests, proxyServiceRequest, holdService, serviceStatus, persistPath, createId, warn, }: LifetimeOptions) => {
    reconcile: () => Promise<void>;
    stop: () => void;
};
export {};
