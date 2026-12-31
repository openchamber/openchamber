import { type JsonObject, type JsonValue } from './shared/json-values.js';
export { getNpmUpdatePermissionError } from './npm-update-permissions.js';
type VersionValue = JsonValue | undefined;
type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';
type DetectionReason = 'forced-env' | 'install-path-owner' | 'global-root-owner' | 'hinted-visible-install' | 'runtime-visible-install' | 'last-resort-visible-install' | 'default-fallback' | 'unmanaged-install';
export interface PackageManagerDetection {
    packageManager: PackageManager | 'electron';
    reason: DetectionReason | 'desktop-runtime';
    packagePath: string | null;
    packageManagerCommand: string | null;
    globalNodeModulesRoot: string | null;
}
export interface UpdateCheckOptions {
    appType?: string | undefined;
    platform?: string | undefined;
    arch?: string | undefined;
    deviceClass?: string | undefined;
    reportUsage?: boolean;
    installId?: string | undefined;
    instanceMode?: string | undefined;
    currentVersion?: VersionValue;
}
export interface UpdateCheckResult {
    available: boolean;
    currentVersion: VersionValue;
    version?: VersionValue;
    body?: string | undefined;
    releaseUrl?: string;
    downloadUrl?: string | undefined;
    nextSuggestedCheckInSec?: number | undefined;
    error?: string;
    packageManager?: PackageManager | 'electron';
    updateCommand?: string;
}
export interface UpdateCommandOptions {
    targetVersion?: VersionValue;
}
export interface ExecuteUpdateOptions extends UpdateCommandOptions {
    silent?: boolean;
}
export declare function getOrCreateInstallId(scope?: string): string;
export declare function detectPackageManagerDetails(fromWorker?: PackageManagerDetection): PackageManagerDetection;
export declare function isUnmanagedInstall(): boolean;
export declare function detectPackageManager(): "electron" | PackageManager;
export declare function getUpdateCommand(pm?: string, options?: UpdateCommandOptions): string;
export declare function getCurrentVersion(): string | number | true | JsonValue[] | JsonObject;
export declare function readUpdateChannel(currentVersion?: string | number | true | JsonValue[] | JsonObject): string;
export declare function fetchRequiredOpenCodeVersion(version: VersionValue): Promise<string | null>;
export declare function checkForUpdates(options?: UpdateCheckOptions): Promise<UpdateCheckResult>;
export declare function executeUpdate(pm?: string, options?: ExecuteUpdateOptions): {
    success: boolean;
    exitCode: number | null;
    error: string;
    installedVersion?: undefined;
} | {
    error?: undefined;
    success: boolean;
    exitCode: 0;
    installedVersion: null;
} | {
    error?: undefined;
    success: boolean;
    exitCode: 0;
    installedVersion: string;
};
