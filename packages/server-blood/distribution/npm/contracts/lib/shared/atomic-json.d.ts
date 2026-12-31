import type fs from 'node:fs/promises';
type TargetFs = Pick<typeof fs, 'realpath' | 'lstat' | 'readlink'>;
type AtomicJsonFs = TargetFs & Pick<typeof fs, 'chmod' | 'mkdir' | 'writeFile' | 'rename' | 'rm'>;
export declare const resolveWriteTarget: (fs: TargetFs, filePath: string, visit?: (component: string) => void) => Promise<string>;
export declare const withJsonTargets: <T>(fs: TargetFs, files: string[], mutate: () => Promise<T>) => Promise<T>;
export declare const writeJsonAtomic: (fs: AtomicJsonFs, filePath: string, json: string, links?: 'follow' | 'replace' | 'pinned', newFileMode?: number, beforeCommit?: () => Promise<void>) => Promise<void>;
export {};
