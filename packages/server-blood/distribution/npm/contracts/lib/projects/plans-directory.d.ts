import type { promises as fs } from 'node:fs';
import type { PlatformPath } from 'node:path';
type PlanDirectoryFiles = Pick<typeof fs, 'lstat' | 'realpath'>;
export declare const resolvePlansDirectory: (fsPromises: PlanDirectoryFiles, path: PlatformPath, project: string, relative: string) => Promise<string | null>;
export {};
