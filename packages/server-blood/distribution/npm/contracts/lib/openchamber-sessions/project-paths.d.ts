import type { resolvePrimaryWorktreeRoot, resolveWorktreeTopLevel } from '../git/index.js';
type Project = {
    path: string;
};
export declare const toPathKey: (value: string | undefined) => string;
export declare const holdsPath: (outer: string, inner: string) => boolean;
export declare const projectPathInPrimaryCheckout: (primaryRoot: string, folder: string, projects: Project[]) => string | null;
export declare const createRegisteredProjectLookup: (git: {
    resolveWorktreeTopLevel: typeof resolveWorktreeTopLevel;
    resolvePrimaryWorktreeRoot: typeof resolvePrimaryWorktreeRoot;
}) => (directory: string, projects: Project[]) => Promise<string | null>;
export {};
