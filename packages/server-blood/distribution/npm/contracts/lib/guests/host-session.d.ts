import type { IntegrationContribution } from '@openchamber/sdk';
import type { TrackerRegistry } from '../trackers/tracker-contract.js';
import type { GuestAuthEntry } from './auth-store.js';
import type { GuestRecord } from './contracts.js';
type Integration = IntegrationContribution | undefined;
export declare const toGuestAuthResponse: (integration: Integration, stored: GuestAuthEntry | null, trackers: TrackerRegistry | null, sections?: GuestRecord['settings']) => Promise<{
    connected: boolean;
    account: string;
    hasClient: boolean;
    settings: {
        [x: string]: string;
    };
    secretsSet: string[];
}>;
export declare const startHostGuestAuthorization: (integration: Integration, trackers: TrackerRegistry | null) => Promise<{
    authorizationUrl: string;
    expiresIn: number;
} | null>;
export declare const disconnectHostGuest: (integration: Integration, trackers: TrackerRegistry | null) => Promise<boolean>;
export declare const resolveHostAccessToken: (integration: Integration, trackers: TrackerRegistry | null) => Promise<string | null>;
export {};
