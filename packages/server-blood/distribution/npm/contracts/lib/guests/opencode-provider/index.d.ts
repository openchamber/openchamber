import http from 'node:http';
import { requestedGuestCapabilities } from '@openchamber/sdk';
import type { GuestCapability } from '@openchamber/sdk';
export type OpenCodeGuest = Parameters<typeof requestedGuestCapabilities>[0] & {
    enabled?: boolean;
    capabilityGrants?: GuestCapability[];
};
export interface GuestOpenCodeProviderOptions {
    currentGuest: (guestId: string) => Promise<OpenCodeGuest | null>;
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => http.OutgoingHttpHeaders;
}
export declare const createGuestOpenCodeProvider: ({ currentGuest, buildOpenCodeUrl, getOpenCodeAuthHeaders }: GuestOpenCodeProviderOptions) => {
    environmentFor: ({ guestId, token }: {
        guestId: string;
        token: string;
    }) => Promise<{
        OPENCHAMBER_OPENCODE_URL: string;
    }>;
    revokeGuest: (guestId: string) => void;
    revokeAll: () => void;
    stop: () => Promise<void>;
};
