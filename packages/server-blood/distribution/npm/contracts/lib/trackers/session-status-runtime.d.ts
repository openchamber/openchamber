import type { TrackerRuntimeEvent, TrackerSessionStatusInput, TrackerSessionStatusResult } from './tracker-contract.js';
type SessionStatusOptions = {
    post: (input: Pick<TrackerSessionStatusInput, 'sessionId'> & {
        kind: 'completed' | 'failure';
    }) => Promise<TrackerSessionStatusResult>;
    label: string;
    warn?: (...args: unknown[]) => void;
};
export declare function createSessionStatusRuntime({ post, label, warn }: SessionStatusOptions): {
    processPayload: (payload: TrackerRuntimeEvent) => void;
    stop: () => void;
};
export {};
