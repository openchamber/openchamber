import type fs from 'node:fs/promises';
import type pathModule from 'node:path';
import type { WorkflowScript } from './script.js';
type SavedWorkflowFile = {
    name: string;
    script: string;
} & ({
    parsed: WorkflowScript;
} | {
    error: string;
});
export declare const savedFingerprint: (script: string) => string;
export declare const createSavedWorkflows: ({ fsPromises, path }: {
    fsPromises: Pick<typeof fs, 'readFile' | 'readdir'>;
    path: Pick<typeof pathModule, 'join'>;
}) => {
    pathOf: (directory: string, name: string) => string;
    read: (directory: string, name: string) => Promise<string>;
    list: (directory: string) => Promise<SavedWorkflowFile[]>;
};
export {};
