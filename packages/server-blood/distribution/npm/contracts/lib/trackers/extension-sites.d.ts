import { z } from 'zod';
import type { StoredTracker } from './extension-accounts.js';
import type { TrackerContribution } from './extension-descriptor.js';
import type { TrackerDescriptor } from './tracker-contract.js';
export declare const normalizeTrackerInstance: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => string | null;
export declare const currentTrackerAccount: (stored: StoredTracker | null) => {
    key: string;
    providerId: string;
    login: string | null;
    instance: string;
    name?: string | undefined;
    avatarUrl?: string | undefined;
    revision: string;
    connectedAt: number;
    status: "invalid" | "valid";
    invalidReason?: string | undefined;
    credential: {
        kind: "token";
        token: string;
        login: string | null;
    } | {
        kind: "oauth";
        accessToken: string;
        refreshToken: string | null;
        expiresAt: number | null;
        target: {
            authorizeUrl: string;
            tokenUrl: string;
        };
    };
} | null;
export declare const trackerAccountOnSite: (stored: StoredTracker | null, instance: string | null | undefined) => {
    key: string;
    providerId: string;
    login: string | null;
    instance: string;
    name?: string | undefined;
    avatarUrl?: string | undefined;
    revision: string;
    connectedAt: number;
    status: "invalid" | "valid";
    invalidReason?: string | undefined;
    credential: {
        kind: "token";
        token: string;
        login: string | null;
    } | {
        kind: "oauth";
        accessToken: string;
        refreshToken: string | null;
        expiresAt: number | null;
        target: {
            authorizeUrl: string;
            tokenUrl: string;
        };
    };
} | null;
export declare const createTrackerSites: ({ descriptor, contribution, label }: {
    descriptor: TrackerDescriptor;
    contribution: TrackerContribution;
    label: string;
}) => {
    siteArg: (instance: string | null | undefined) => string | null;
    accountInstanceFor: (stored: StoredTracker | null, typed: string | undefined) => any;
    oauthInstanceFor: (stored: StoredTracker | null, typed: string | undefined) => any;
    reconnectInstance: (stored: StoredTracker | null, reconnect: string | null, typed: string | undefined) => string | null;
    matchUrl: (value: string) => {
        identifier: string;
        instance: string;
    } | null;
    identifierPattern: RegExp;
    directIdentifierOf: (query: string | undefined, instance?: string | null) => {
        identifier: string;
        linked: boolean;
        instance: string | null;
    } | null;
};
