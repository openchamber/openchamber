export interface NpmUpdatePermissionCheckOptions {
    packagePath?: string;
}
export declare function getNpmUpdatePermissionError(pm: string, options?: NpmUpdatePermissionCheckOptions): {
    directory: string;
    message: string;
} | null;
