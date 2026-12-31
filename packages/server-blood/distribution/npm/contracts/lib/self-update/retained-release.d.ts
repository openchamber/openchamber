export declare function releaseTree(packagePath: string, packageManager: string): string;
export declare function openRetainedRelease(packagePath: string, packageManager: string): {
    lock: {
        acquire(): boolean;
        assignUnit(managerFlags: string[], unit: string): void;
        release(): void;
    };
    discardStalePrevious: () => void;
    installScript: (version: string, command: string) => string;
    discardPreviousScript: string;
    retain: () => boolean;
    restore: () => boolean;
    stash: (version: string) => boolean;
    discardPrevious: () => boolean;
    recover(): void;
    isReady(version: string): boolean;
    activate(version: string): void;
    deactivate(version: string): void;
};
export type RetainedRelease = ReturnType<typeof openRetainedRelease>;
