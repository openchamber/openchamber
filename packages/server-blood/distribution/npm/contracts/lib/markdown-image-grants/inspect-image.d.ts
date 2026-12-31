import type fs from 'node:fs/promises';
import type nodePath from 'node:path';
export interface LocalImageInspectionOptions {
    source: string;
    directory: string | null | undefined;
    fsPromises: Pick<typeof fs, 'realpath' | 'open'>;
    path: Pick<typeof nodePath, 'relative' | 'isAbsolute'> & {
        resolve(...paths: (string | null | undefined)[]): string;
    };
}
export type LocalImageInspection = {
    status: 'error' | 'missing';
} | {
    status: 'ready';
    path: string;
    outsideWorkspace: boolean;
    size: number;
};
export declare const inspectLocalImage: ({ source, directory, fsPromises, path }: LocalImageInspectionOptions) => Promise<LocalImageInspection>;
