import { z } from 'zod';
import type { runGitCommand } from '../git/service.js';
export declare const MAX_PROJECT_FILES = 100;
export declare const MAX_PROJECT_FILE_BYTES: number;
export declare const MAX_PROJECT_FILES_TOTAL_BYTES: number;
export declare const NON_REPLACING_PROJECT_FILES_ROUTE = "/api/openchamber/node/projects/files/copy";
export declare const copiedProjectFilesSchema: z.ZodObject<{
    written: z.ZodArray<z.ZodString>;
    kept: z.ZodArray<z.ZodString>;
}, z.core.$strip>;
type Git = typeof runGitCommand;
export declare class ProjectFilesError extends Error {
    readonly code: string;
    readonly statusCode: number;
    constructor(code: string, message: string, statusCode?: number);
}
export declare const projectFilesSchema: z.ZodObject<{
    directory: z.ZodString;
    files: z.ZodArray<z.ZodObject<{
        path: z.ZodString;
        content: z.ZodString;
        mode: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type ProjectFilesRequest = z.infer<typeof projectFilesSchema>;
export declare const relativeProjectPath: (value: string) => string | null;
export declare const fileModeOf: (mode?: number) => number;
export declare function readIgnoredProjectFile(directory: string, relative: string, git: Git): Promise<{
    content: Buffer<ArrayBuffer>;
    mode: number;
} | null>;
export declare function writeProjectFiles({ directory, files }: ProjectFilesRequest, { isIgnored, git }: {
    isIgnored: (root: string, relative: string) => Promise<boolean>;
    git: Git;
}): Promise<{
    written: string[];
    kept: string[];
}>;
export declare function carryProjectFiles(projectDirectory: string, worktreeDirectory: string, git: Git, logger?: Pick<Console, 'warn'>): Promise<void>;
export {};
