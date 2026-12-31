import type { TrackerEntry, TrackerImplementation } from './tracker-contract.js';
import type { createExtensionTracker } from './extension-tracker.js';
export type RegisteredTrackerImplementation = TrackerImplementation | (ReturnType<typeof createExtensionTracker> & {
    hostAccess?: never;
});
export type ExtensionTrackerEntry = {
    descriptor: TrackerEntry['descriptor'];
    load(): Promise<RegisteredTrackerImplementation>;
    uncached?: boolean;
};
export declare const BUILT_IN_TRACKERS: readonly Readonly<{
    descriptor: import("./tracker-contract.js").TrackerDescriptor;
    load: () => Promise<TrackerImplementation>;
}>[];
export declare function createTrackerRegistry(entries?: readonly TrackerEntry[], { foreignIds }?: {
    foreignIds?: readonly string[];
}): Readonly<{
    has: (id: string) => boolean;
    descriptor: (id: string) => import("./tracker-contract.js").TrackerDescriptor | null;
    descriptors: () => readonly import("./tracker-contract.js").TrackerDescriptor[];
    list: () => readonly string[];
    uncached: (id: string) => boolean;
    implementation: (id: string) => Promise<RegisteredTrackerImplementation | null>;
    attachExtension: (entry: ExtensionTrackerEntry) => void;
    detachExtension: (id: string) => boolean;
}>;
