import { type BigIntStats } from 'node:fs';
import type fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
export type PlanFiles = Pick<typeof fs, 'open' | 'lstat'>;
export declare const PLAN_FILE_MAX_BYTES: number;
export declare const withPlanFile: <T>(fsPromises: PlanFiles, filePath: string, access: 'read' | 'write', operate: (handle: FileHandle, stat: BigIntStats) => Promise<T>) => Promise<T | null>;
export declare const readPlanHandle: (handle: FileHandle, limit?: number) => Promise<{
    text: string;
    complete: boolean;
}>;
export declare const PLAN_FILE_TOO_LARGE = "plan_file_too_large";
export declare const readPlanFile: (fsPromises: PlanFiles, filePath: string) => Promise<string | null>;
export declare const writePlanFile: (fsPromises: PlanFiles, filePath: string, raw: string, expectedRaw: string | undefined) => Promise<"changed" | "written" | null>;
