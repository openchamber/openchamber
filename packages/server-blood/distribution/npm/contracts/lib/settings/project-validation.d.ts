import type fsModule from 'node:fs/promises';
export declare const createProjectValidation: (fsPromises: Pick<typeof fsModule, 'stat'>) => (projects: unknown[]) => Promise<{
    path?: unknown;
}[]>;
