export declare const SUBMODULE_DISCOVERY_LIMITS: Readonly<{
    maxManifestBytes: number;
    maxGitlinkBytes: number;
    maxModules: 256;
    maxPathDepth: 16;
    maxRecursionDepth: 8;
    maxPublicRecords: 256;
}>;
type DiscoveryLimits = {
    [Key in keyof typeof SUBMODULE_DISCOVERY_LIMITS]: number;
};
export interface SubmoduleEntry {
    name: string;
    path: string;
    url: string;
    update: string;
    gitlink: string;
}
export interface SubmoduleManifest {
    recursionDepth: number;
    modules: readonly Readonly<SubmoduleEntry>[];
}
export declare function parseSubmoduleManifest({ gitmodulesConfig, gitlinks, recursionDepth }: {
    gitmodulesConfig: string | Buffer;
    gitlinks: string | Buffer;
    recursionDepth?: number;
}, limitOverrides?: Partial<DiscoveryLimits>): Readonly<SubmoduleManifest>;
export declare const createGitlinksStream: () => Readonly<{
    write(chunk: Buffer): void;
    complete(): string;
}>;
export {};
