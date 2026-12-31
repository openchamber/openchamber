export interface OpenCodeUpgradeInput {
    isExternal: boolean;
    isSharedService?: boolean;
    hasManagedProcess: boolean;
    activeBinary: string | null | undefined;
    isBundledBinary: (binary: string) => boolean;
    pinnedByPolicy?: boolean;
}
export type OpenCodeUpgradeCapability = {
    supported: false;
    manager: 'external';
    reason: 'external';
} | {
    supported: false;
    manager: 'administrator';
    reason: 'policy';
} | {
    supported: false;
    manager: null;
    reason: 'unavailable';
} | {
    supported: false;
    manager: 'openchamber';
    reason: 'bundled';
} | {
    supported: true;
    manager: 'opencode';
    reason: null;
};
export declare const resolveOpenCodeUpgradeCapability: ({ isExternal, isSharedService, hasManagedProcess, activeBinary, isBundledBinary, pinnedByPolicy, }: OpenCodeUpgradeInput) => OpenCodeUpgradeCapability;
