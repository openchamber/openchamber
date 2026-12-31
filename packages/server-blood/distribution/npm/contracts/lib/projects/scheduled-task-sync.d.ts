import type { JsonValue } from '../shared/json-values.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskWriteOptions } from './contracts.js';
type TaskSnapshot = {
    scheduledTasks: ScheduledTask[];
    rawTasksByID: Map<string, JsonValue>;
};
type ImportDefinition = {
    input: ScheduledTaskInput;
    runsOn: string | null;
    enabled: boolean;
};
type Dependencies<Snapshot extends TaskSnapshot> = {
    withLock<T>(project: string, run: () => Promise<T>): Promise<T>;
    read(project: string): Promise<Snapshot>;
    write(project: string, snapshot: Snapshot, tasks: ScheduledTask[], replacedIDs: Set<string>): Promise<void>;
    createId(): string;
    normalize(input: ScheduledTaskInput, existing: ScheduledTask | null): ScheduledTask;
};
export declare const createScheduledTaskSync: <Snapshot extends TaskSnapshot>(deps: Dependencies<Snapshot>) => {
    assignOwnership: (task: ScheduledTask, existing: ScheduledTask | null | undefined, { localRunState, consumedOnce }?: ScheduledTaskWriteOptions) => void;
    notifyTasks: (hint?: {
        origin: 'user';
    }) => void;
    isForeignLoopBinding: (task: ScheduledTask) => boolean;
    mayBeSynced: (task: Pick<ScheduledTask, 'runsOn' | 'syncEnabled' | 'takenOver'>) => boolean;
    methods: {
        configureTaskSyncDevice: (id: string | null, previousIds?: string[]) => void;
        ownsScheduledTask: (task: ScheduledTask) => boolean;
        listSyncTasks: (project: string) => Promise<ScheduledTask[]>;
        importScheduledTask: (project: string, id: string, definition: ImportDefinition | null, matches: (task: ScheduledTask | null) => boolean, canonical: (task: ScheduledTask) => boolean, targetStillMatches: () => boolean) => Promise<"applied" | "changed" | "invalid" | "unavailable">;
        subscribeTasks: (listener: (hint?: {
            origin: 'user';
        }) => void) => () => void;
    };
};
export {};
