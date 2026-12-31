import { type TrackerContribution } from '@openchamber/sdk';
import type { TrackerDescriptor } from './tracker-contract.js';
export type { TrackerContribution } from '@openchamber/sdk';
export declare const TRACKER_URL_PATTERNS_MAX: number;
export declare const identifierPatternOf: (kind: TrackerContribution['identifier']) => string;
export declare const compileTrackerUrlTemplate: (template: string, kind: TrackerContribution['identifier'], fail?: (reason: string) => never) => {
    path: string;
    query?: undefined;
} | {
    path: string;
    query: {
        name: string;
    };
};
export declare const identifierOfPattern: (pattern: string) => any;
export declare const templateOfTrackerUrl: (pattern: {
    path: string;
    query?: {
        name: string;
    } | undefined;
}, kind: TrackerContribution['identifier']) => string;
export declare function buildExtensionTrackerDescriptor({ guestId, contribution, instance, instances }: {
    guestId: string;
    contribution: TrackerContribution;
    instance?: string | null;
    instances?: readonly (string | null)[];
}): Readonly<TrackerDescriptor>;
export declare const createDescriptorUrlMatcher: (descriptor: Pick<TrackerDescriptor, 'identifierPattern' | 'urlPatterns'>) => (value: string) => string | null;
