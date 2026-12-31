interface MemoryProjectDependencies {
    listProjectPaths: () => Promise<string[] | null>;
    resolvePrimaryWorktreeRoot: (directory: string) => Promise<{
        root: string;
    } | null>;
    managedProjectRoots?: string[];
}
export declare const createMemoryProjectResolver: (dependencies: MemoryProjectDependencies) => (directory: string | null | undefined) => Promise<string>;
export {};
