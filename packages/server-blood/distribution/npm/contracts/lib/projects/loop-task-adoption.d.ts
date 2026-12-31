import type { DiscoveredLoop, LoopDefinition } from '../scheduled-tasks/loops.js';
import type { JsonObject } from '../shared/json-values.js';
import type { ScheduledTask } from './contracts.js';
export declare const isRunInProgress: ({ state }: ScheduledTask) => boolean;
export declare const adoptLoopDefinition: (task: ScheduledTask, loop: {
    filePath: string;
    definition: LoopDefinition;
}, ownedHere: boolean) => {
    name: string;
    enabled: boolean;
    schedule: {
        kind: 'cron';
        cron: string;
        timezone?: string;
    };
    id: string;
    state: import("./contracts.js").ScheduledTaskState;
    loopApproval?: 'required' | 'outdated';
    runInWorktree?: boolean;
    baseBranch?: string;
    cleanupWorktree?: boolean;
    targetSessionId?: string;
    runsOn?: string;
    syncEnabled?: boolean;
    takenOver?: true;
    execution: {
        prompt: string;
        providerID: string;
        modelID: string;
        checkOnChange?: boolean;
        variant?: string;
        agent?: string;
        useDefaults?: boolean;
        goalEnabled?: boolean;
        goalTokenBudget?: number;
        permissionAutoAccept?: boolean;
        check: string | undefined;
    };
    loopFile: string;
};
export declare const loopAdoptionGuard: (tasks: ScheduledTask[], ownedHere: (task: ScheduledTask) => boolean) => (task: ScheduledTask, loop: {
    filePath: string;
}) => boolean;
export declare const holdUnapprovedLoops: (loops: DiscoveredLoop[], approvals: JsonObject, heldBack: Map<string, NonNullable<ScheduledTask['loopApproval']>>) => DiscoveredLoop[];
