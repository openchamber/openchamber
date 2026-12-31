import type { ScheduledTask, SharedProjectDocument } from './contracts.js';
export type DeletedTask = {
    scope: string;
    id: string;
};
type StoredTask = Pick<ScheduledTask, 'id' | 'loopFile' | 'runsOn' | 'syncEnabled' | 'takenOver'>;
type Dependencies = {
    read(filePath: string, missingCodes: string[], strict: boolean): Promise<SharedProjectDocument | null>;
    write(filePath: string, document: SharedProjectDocument): Promise<void>;
    lock<Result>(key: string, filePath: string, mutate: () => Promise<Result>): Promise<Result>;
    lockProject(projectID: string, mutate: () => Promise<void>): Promise<void>;
    readTasks(projectID: string): Promise<StoredTask[] | null>;
    mayBeSynced(task: StoredTask): boolean;
    storageIdOf(projectID: string): string;
};
export declare const createDeletedTaskRecords: (filePath: string, { read, write, lock, lockProject, readTasks, mayBeSynced, storageIdOf }: Dependencies) => {
    list: () => Promise<{
        deleted: {
            scope: string;
            id: string;
        }[];
        checkedProjects: string[];
    }>;
    record: (tasks: DeletedTask[], checkedProjects?: string[]) => Promise<DeletedTask[]>;
    recordTasks: (projectID: string, tasks: StoredTask[], change: () => Promise<void>) => Promise<void>;
    saveTask: (projectID: string, id: string, change: () => Promise<void>) => Promise<void>;
    reopen: (projectID: string, task: DeletedTask) => Promise<boolean>;
    forget: (tasks: DeletedTask[]) => Promise<void>;
    forgetPresent: (projectID: string, task: DeletedTask) => Promise<void>;
};
export {};
