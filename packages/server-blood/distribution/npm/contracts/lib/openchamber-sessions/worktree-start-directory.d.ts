import { type SessionDirectoryCanonicalizer } from '../opencode/directory-canonicalization.js';
export interface StartDirectoryResult {
    directory: string;
    fallback: null | 'unknown' | 'missing' | 'unverified';
}
interface StartDirectoryDependencies {
    resolveWorktreeTopLevel: (directory: string) => Promise<{
        prefix?: string;
    }>;
    validateWorktreeDirectory: (directory: string, worktreeRoot: string) => Promise<{
        valid: boolean;
        insideWorktreeRoot: boolean;
    }>;
    warn?: (message: string, cause: unknown) => void;
    getSessionDirectoryCanonicalizer?: SessionDirectoryCanonicalizer | null;
}
export declare const createStartDirectoryResolver: ({ resolveWorktreeTopLevel, validateWorktreeDirectory, warn, getSessionDirectoryCanonicalizer, }: StartDirectoryDependencies) => (input: {
    projectPath: string;
    worktreeRoot: string;
}) => Promise<StartDirectoryResult>;
export {};
