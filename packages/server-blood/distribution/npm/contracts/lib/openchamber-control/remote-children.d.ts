import type { RemoteOwner } from '../session-lineage.js';
import type { ParentMessage } from '../dispatch-results/runtime.js';
import type { HubCaller } from '../node-self/routes.js';
import type { PendingStart } from '../node-self/pending-starts.js';
import type { SlotReservation } from '../node-self/slots.js';
import { type SentPrompt } from '../dispatch-results/asked.js';
import type { ControlInput } from './contracts.js';
import type { ControlOptions } from './service.js';
export declare const NOT_REMOTE: unique symbol;
export interface RemoteCreateOptions {
    authority?: string;
    remoteOwner?: RemoteOwner;
    remoteHubLabel: string;
    beforePrompt: (sessionId: string) => Promise<void>;
}
export type MachineAnswer = object;
type StartTracking = {
    trackStart: () => Promise<PendingStart>;
    reserveSlot?: (() => Promise<SlotReservation>) | undefined;
} | {
    trackStart?: (() => Promise<PendingStart>) | undefined;
    reserveSlot: () => Promise<SlotReservation>;
};
export type MachineWork = {
    ownerOf?: (sessionId: string) => Promise<string | null | undefined>;
    route: <Answer>(action: string, input: ControlInput, contextDirectory: ControlInput['directory'], options: ControlOptions, here: (input?: ControlInput, chosenByAuto?: true) => Promise<Answer>) => Promise<Answer | MachineAnswer>;
} & StartTracking;
interface RemoteEntry {
    parentSessionId: string;
    sessionId: string;
    dispatchedAt: number;
    afterIdleId?: string | null;
    remoteOwner: {
        hub: string;
        hubLabel: string;
    };
    follow: boolean;
    chosenByAuto?: true;
    prompt?: SentPrompt;
}
type RemoteChildrenDependencies = StartTracking & {
    registered?: (hub: string, parent: string, sessionId: string) => boolean;
    defer?: (entry: RemoteEntry) => Promise<void>;
    syncTeam?: ReturnType<typeof import('../session-knowledge/runtime.js').createSessionKnowledgeRuntime>['syncTeam'] | undefined;
    register: (entry: RemoteEntry) => Promise<{
        id: string;
    }>;
    noteParentMessage: (message: ParentMessage) => Promise<void>;
    unregister: (id: string) => Promise<void>;
    readSession: (sessionId: string) => Promise<{
        metadata?: unknown;
        time?: {
            archived?: number | null;
        };
    }>;
    archive: (sessionId: string) => Promise<{
        failedIds: string[];
    }>;
    interrupt?: ((sessionId: string) => Promise<boolean>) | undefined;
    now?: () => number;
};
export declare const createRemoteChildren: (dependencies: RemoteChildrenDependencies) => {
    run: (action: string, input: ControlInput, caller: HubCaller | undefined, runAction: (options: RemoteCreateOptions | null) => Promise<object>) => Promise<typeof NOT_REMOTE | object>;
};
export {};
