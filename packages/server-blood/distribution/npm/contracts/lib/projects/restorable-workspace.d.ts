export type RestoreTargetVerdict = 'restorable' | 'stale' | 'unknown';
export interface RestoreTargetContext {
    resolveDirectory: (value: string) => string | null;
    refuseDirectory: (directory: string) => string | null;
    keptRoots: string[];
}
export declare const inspectRestoreTarget: (value: string, { resolveDirectory, refuseDirectory, keptRoots }: RestoreTargetContext) => Promise<RestoreTargetVerdict>;
