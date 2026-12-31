import type { BindingRead } from './binding-service-contracts.js';
import type { ProviderDescriptor, ProviderImplementation, ProviderReadContext } from './provider-contract.js';
type ProviderIdentity = Pick<ProviderReadContext, 'provider' | 'instance'>;
export type ChangeRequestHead = Awaited<ReturnType<NonNullable<ProviderImplementation['resources']['readChangeRequestHead']>>>;
export interface ReadContextOptions {
    readBinding(directory: string): Promise<BindingRead>;
    providers: {
        list(): readonly ProviderDescriptor[];
        implementation(id: string): Promise<{
            auth: Pick<ProviderImplementation['auth'], 'ownsHost' | 'listInstances' | 'listSshHosts'>;
        } | null>;
    };
    readCurrentAccountId(identity: ProviderIdentity): Promise<string | null>;
}
export interface ChangeRequestWorktreeOptions extends ReadContextOptions {
    readChangeRequestHead(input: {
        context: ProviderReadContext;
        number: number;
    }): Promise<ChangeRequestHead>;
}
export declare const createReadContexts: ({ readBinding, providers, readCurrentAccountId }: ReadContextOptions) => (directory: string) => Promise<ProviderReadContext[]>;
export declare const createChangeRequestWorktreeSource: ({ readChangeRequestHead, ...options }: ChangeRequestWorktreeOptions) => ({ directory, number }: {
    directory: string;
    number: number;
}) => Promise<{
    headBranch: string;
    sourceRequest: {
        context: ProviderReadContext;
        project: {
            id: string;
            owner: string;
            name: string;
        };
        number: number;
        expectedHeadSha: string;
        requestedRemoteName: string;
    };
}>;
export {};
