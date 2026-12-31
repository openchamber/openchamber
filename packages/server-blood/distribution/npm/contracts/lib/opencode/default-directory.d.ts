import { type RestoreTargetContext } from '../projects/restorable-workspace.js';
export declare const readWarmupDirectories: ({ readSettings, isTrusted, updateSettings, resolveDirectory, refuseDirectory, chatRoots }: {
    readSettings: () => Promise<{
        lastDirectory?: unknown;
        projects?: Array<{
            path?: string;
            lastOpenedAt?: number;
        } | null>;
    } | null>;
    isTrusted: (directory: string) => Promise<boolean>;
    updateSettings: (resolveChanges: (current: {
        lastDirectory?: unknown;
    }) => {
        lastDirectory?: string;
    }) => Promise<object>;
} & Omit<RestoreTargetContext, 'keptRoots'> & {
    chatRoots: string[];
}) => Promise<string[]>;
export declare const isUsableDirectory: (directory: string | null) => Promise<boolean>;
export declare const createDefaultDirectory: ({ getWarmupDirectories, noProjectDirectory, now }: {
    getWarmupDirectories: () => Promise<Array<string | null>>;
    noProjectDirectory: string | null;
    now: () => number;
}) => {
    get: () => Promise<string | null>;
    note: (directory: string | null, isAllowed?: (directory: string) => Promise<boolean>) => Promise<void>;
    warm: () => Promise<(string | null)[]>;
};
