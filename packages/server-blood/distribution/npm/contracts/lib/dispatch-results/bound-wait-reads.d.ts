import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { RunningWorkItem, WatchedItem } from './bound-wait.js';
import type { OwnWork } from './own-work.js';
import type { DispatchEntry } from './runtime.js';
interface BoundWaitReadsOptions {
    fetchImpl: typeof fetch;
    buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    timeoutMs: number;
    sharesFilesystem: () => boolean;
    activityProbe: Pick<SessionActivityProbe, 'fetchActiveSessionStatuses'>;
    readOwnWork: (sessionId: string, active: ReadonlySet<string>) => Promise<OwnWork | null>;
    entries: () => Iterable<DispatchEntry>;
}
export declare const shellOutputTime: (file: string) => Promise<number | undefined>;
export declare const createBoundWaitReads: ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, activityProbe, readOwnWork, entries, sharesFilesystem }: BoundWaitReadsOptions) => {
    readShell: (id: string, directory: string) => Promise<"gone" | {
        status: string;
        file: string;
        exit?: number | undefined;
        lastOutputAt: number | undefined;
    } | null>;
    readWork: (sessionId: string, directory: string) => Promise<RunningWorkItem[] | null>;
    boundWait: (sessionId: string) => WatchedItem[] | null;
};
export {};
