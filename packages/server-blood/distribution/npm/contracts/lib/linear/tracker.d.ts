import { readLinearAuthStatus } from './auth-status.js';
import { readTrimmedString } from './parse.js';
import type { TrackerDescriptor, TrackerAuthStatus, TrackerImplementation } from '../trackers/tracker-contract.js';
import type { linearLibraries } from './index.js';
import type { createLinearSessionStatusRuntime } from './status-runtime.js';
import type { HOST_LINEAR_API_ORIGIN } from '@openchamber/sdk';
export declare const LINEAR_TRACKER_DESCRIPTOR: TrackerDescriptor;
export declare function linearStateCategory(type: string | null): "backlog" | "canceled" | "done" | "in-progress" | "todo" | "triage" | null;
export declare function linearPriority(value: number | null): "high" | "low" | "medium" | "none" | "urgent" | null;
export declare function linearStatusOfStateFilter(state: string): string | null;
export declare function matchLinearUrl(value: Parameters<typeof readTrimmedString>[0]): string | null;
export declare function toTrackerAuthStatus(status: Awaited<ReturnType<typeof readLinearAuthStatus>> | null): TrackerAuthStatus;
type TrackerLibraries = typeof linearLibraries & {
    createLinearSessionStatusRuntime: typeof createLinearSessionStatusRuntime;
    HOST_LINEAR_API_ORIGIN: typeof HOST_LINEAR_API_ORIGIN;
};
export declare function createLinearTracker(libraries: TrackerLibraries): TrackerImplementation;
export declare const linearTracker: Readonly<{
    descriptor: TrackerDescriptor;
    load: () => Promise<TrackerImplementation>;
}>;
export {};
