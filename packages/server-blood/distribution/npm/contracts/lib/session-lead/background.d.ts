import { type SessionActivityProbe } from '../opencode/session-activity.js';
import type { JsonValue } from '../event-stream/contracts.js';
interface Options {
    probe: SessionActivityProbe;
    ownerOf: (key: string, track?: string) => string | null;
    untrack?: (key: string) => void;
    hasLeads?: () => boolean;
    update: (key: string, owner: string | null) => void;
    changedOverview?: ((owner: string) => void) | undefined;
    recheck?: (owner: string) => void;
}
export declare function trackBackground({ probe, ownerOf, update, changedOverview, recheck, untrack, hasLeads }: Options): {
    recover: () => Promise<void>;
    observe: (payload: JsonValue, node?: string) => void;
    reconcile: (only?: string) => void;
    drop: (node: string) => void;
    connected: (node: string) => void;
    stop: () => void;
    snapshot: (owner: string) => {
        observedBackgroundOwners: number;
        localJobSnapshot: string;
        remoteJobs: string;
    };
    remoteWait: (keys: ReadonlySet<string>, since: number) => "image" | "shell" | undefined;
};
export {};
