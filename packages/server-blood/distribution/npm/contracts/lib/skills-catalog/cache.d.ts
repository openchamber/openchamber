import type { SkillsScanResult } from './scan.js';
export declare function getCacheKey({ normalizedRepo, ref, subpath, identityId }: {
    normalizedRepo: string;
    ref?: string | null;
    subpath?: string | null;
    identityId?: string | null;
}): string;
export declare function getCachedScan(key: string): object | null;
export declare function setCachedScan(key: string, value: SkillsScanResult, ttlMs?: number): void;
export declare function clearCache(): void;
export declare function scanWithCache(key: string, loader: () => Promise<SkillsScanResult>, { refresh }?: {
    refresh?: boolean | undefined;
}): Promise<object>;
