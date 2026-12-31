import type { NetworkOperationsOptions, RepositoryAuthority } from './network-execution-contracts.js';
interface HydrationSourceInput {
    directory: string;
    parentRemoteName: string;
    repositoryAuthority: RepositoryAuthority;
    validateGitTransportContext: NonNullable<NetworkOperationsOptions['validateGitTransportContext']>;
    readConfiguredUrl(): Promise<string>;
    inspect(endpoint: string): Promise<{
        sourceRequired: boolean;
        requirements: readonly unknown[];
    }>;
}
export declare const resolveHydrationSource: ({ directory, parentRemoteName, repositoryAuthority, validateGitTransportContext, readConfiguredUrl, inspect, }: HydrationSourceInput) => Promise<string>;
export {};
