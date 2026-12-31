import { z } from 'zod';
type RawGit = {
    raw: (args: string[]) => Promise<string>;
};
export declare const requestedRevertScopeSchema: z.ZodCatch<z.ZodEnum<{
    all: "all";
    unstaged: "unstaged";
    working: "working";
}>>;
type RequestedRevertScope = z.infer<typeof requestedRevertScopeSchema>;
export declare function resolveRevertScope(git: RawGit, pathspec: string, filePath: string, requested: RequestedRevertScope): Promise<'all' | 'working'>;
export declare function unstageForRevert(git: RawGit, pathspec: string): Promise<void>;
export {};
