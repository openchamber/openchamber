export declare function createReleaseLock(lockPath: string): {
    acquire(): boolean;
    assignUnit(managerFlags: string[], unit: string): void;
    release(): void;
};
