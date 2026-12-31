export interface NpmPackagePayload {
    ok: true;
    latest: string | null;
    versions: string[];
    distTags: Record<string, string>;
}
export interface NpmLookupError {
    ok: false;
    status: number | 'network';
    error: string;
}
export type NpmLookupResult = NpmPackagePayload | NpmLookupError;
export interface NpmInfoOptions {
    forceRefresh?: boolean;
}
export declare function lookupNpmPackage(name: string): Promise<NpmLookupResult>;
export declare function getNpmInfo(name: string, options?: NpmInfoOptions): Promise<NpmLookupResult>;
export declare function clearCache(): void;
