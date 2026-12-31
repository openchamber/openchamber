import pathModule from 'node:path';
import { type Reachability } from '../directory-reachability/index.js';
export interface CanonicalPathsDependencies {
    path: Pick<typeof pathModule, 'join'>;
    platform: string;
    realpath: (value: string) => Promise<string>;
    readdir: (value: string) => Promise<string[]>;
    checkDirectory: (value: string) => Promise<Reachability>;
    refreshWaitMs?: number;
}
export declare const createCanonicalPaths: ({ path, platform, realpath, readdir, checkDirectory, refreshWaitMs }: CanonicalPathsDependencies) => {
    of: (value: string) => string;
    refresh: (values: Iterable<string>) => Promise<void>;
};
export declare const createServerCanonicalPaths: () => {
    of: (value: string) => string;
    refresh: (values: Iterable<string>) => Promise<void>;
};
