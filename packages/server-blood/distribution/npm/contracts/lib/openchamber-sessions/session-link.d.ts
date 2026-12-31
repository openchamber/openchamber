import type { TrackerImplementation, TrackerRegistry } from '../trackers/tracker-contract.js';
import type { LinkedIssuesPatch } from './session-linked-issues.js';
import type { JsonValue } from '@opencode/client';
import type { SessionMetadata } from './session-metadata-store.js';
export interface LinkEntry {
    id: string;
    title: string;
    url: string;
    kind: 'issue' | 'pull' | 'tracker' | 'linear' | 'external';
    linkedAt: number;
    number?: number;
    provider?: string;
    identifier?: string;
    instance?: string;
    thread?: 'change' | 'issue';
}
type LinkEntryResult = {
    entry: LinkEntry;
    error?: never;
} | {
    error: string;
    entry?: never;
};
type MatchTrackerUrl = (url: string) => {
    provider: string;
    identifier: string;
    instance?: string | null;
} | null;
interface LinkMatchOptions {
    matchTrackerUrl?: MatchTrackerUrl | undefined;
}
interface LinkerOptions {
    updateMetadata: (sessionId: string, decide: (current: SessionMetadata | undefined) => LinkedIssuesPatch | null, options: {
        directory: string;
    }) => Promise<{
        changed: boolean;
    }>;
    createError: (message: string, status: number) => Error;
    trackers?: {
        list: TrackerRegistry['list'];
        implementation: (id: string) => Promise<Pick<TrackerImplementation, 'matchUrl'> | null>;
    } | null;
    now?: () => number;
}
interface LinkRequest {
    sessionId: string | null | undefined;
    directory?: string | null | undefined;
    link: unknown;
}
interface UnlinkRequest {
    sessionId: string | null | undefined;
    directory?: string | null | undefined;
    target: {
        url?: JsonValue | undefined;
        identifier?: JsonValue | undefined;
    } | null | undefined;
}
export declare const buildLinkEntry: (input: LinkRequest['link'], linkedAt: number, { matchTrackerUrl }?: LinkMatchOptions) => LinkEntryResult;
export declare const buildLinkPatch: (metadata: SessionMetadata | JsonValue | undefined, entry: LinkEntry) => LinkedIssuesPatch | null;
export declare const createSessionLinker: ({ updateMetadata, createError, trackers, now }: LinkerOptions) => {
    link: ({ sessionId, directory, link: input }: LinkRequest) => Promise<{
        sessionId: string;
        linked: LinkEntry;
        changed: boolean;
    }>;
    unlink: ({ sessionId, directory, target }: UnlinkRequest) => Promise<{
        sessionId: string;
        unlinked: {
            id: string;
            number: number | undefined;
            title: string | undefined;
            url: string | undefined;
            kind: string | undefined;
        }[];
        changed: boolean;
    }>;
};
export {};
