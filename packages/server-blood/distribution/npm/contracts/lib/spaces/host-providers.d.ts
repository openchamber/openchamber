import type { ProviderEntity } from '../opencode/config-v2.js';
import type { OpenCodeConfigLayers } from '../opencode/config-files.js';
export interface HostProvidersOptions {
    readLayers?: (directory: string | null) => Pick<OpenCodeConfigLayers, 'userConfig' | 'userOverrideConfig' | 'projectConfig' | 'customConfig'>;
    readStoredKey?: (providerId: string) => Promise<string | null>;
    hostEnvironment?: NodeJS.ProcessEnv;
}
export interface ProviderPackages {
    package?: ProviderEntity['package'];
    models?: ProviderEntity['models'];
}
export declare const headerOfPackage: (packageName: string | undefined) => string | null;
export declare const headerOfProvider: ({ package: packageName, models }: ProviderPackages) => string | null;
export declare const windowUpstreamOf: <Value>(baseURL: Value) => string | null;
export declare const isLoopbackUrl: <Value>(baseURL: Value) => boolean;
export declare function createHostProviders({ readLayers, readStoredKey, hostEnvironment }?: HostProvidersOptions): {
    read: (providerId: string, directory: string | null) => Promise<{
        id: string;
        name: string;
        package: string | undefined;
        baseURL: {} | null;
        headers: Record<string, string>;
        models: Record<string, import("../opencode/config-v2-contracts.js").ProviderModelEntity>;
        key: string | null;
    } | null>;
    list: (directory: string | null) => Promise<{
        id: string;
        name: string;
        package: string | undefined;
        baseURL: {} | null;
        loopback: boolean;
        models: string[];
        hasKey: boolean;
        supported: boolean;
    }[]>;
};
