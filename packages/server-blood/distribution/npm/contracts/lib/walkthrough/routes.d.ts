import type { Application } from '../shared/http-contracts.js';
import type { ProviderReadContext } from '../source-control/provider-contract.js';
import type { WalkthroughSource } from './contracts.js';
interface ReadContextInput {
    repositoryId?: unknown;
    provider?: unknown;
    instance?: unknown;
    accountId?: unknown;
    bindingRevision?: unknown;
    primaryRemote?: unknown;
}
type WalkthroughModule = typeof import('./index.js');
type PullRequestModule = typeof import('./pull-request.js');
export interface PullRequestOptions {
    allowEmpty?: boolean;
    sourceRepo: Extract<WalkthroughSource, {
        kind: 'pr';
    }>['sourceRepo'] | null;
    revision?: string | undefined;
}
export interface PullRequestFileOptions extends Omit<PullRequestOptions, 'allowEmpty'> {
    path: string;
    previousPath?: string | undefined;
    status: string;
    binary: boolean;
}
export interface WalkthroughRouteService extends Pick<WalkthroughModule, 'getWalkthrough' | 'generateWalkthrough' | 'getRepositoryRootFor' | 'getGenerationStage' | 'cancelWalkthroughGeneration'> {
    getPullRequestDiff(directory: string, number: number, context: ProviderReadContext | undefined, options: PullRequestOptions): ReturnType<PullRequestModule['getPullRequestDiff']>;
    getPullRequestFileContents(directory: string, number: number, context: ProviderReadContext | undefined, options: PullRequestFileOptions): ReturnType<PullRequestModule['getPullRequestFileContents']>;
    readWalkthroughInstructions?: (directory: string) => Promise<string>;
}
export interface WalkthroughRouteDependencies {
    getWalkthroughService(): Promise<WalkthroughRouteService>;
    validateReadContext?: (input: ReadContextInput & {
        directory: string;
        bindingRevision: number;
    }) => Promise<ProviderReadContext>;
}
export declare function registerWalkthroughRoutes(app: Application, { getWalkthroughService, validateReadContext }: WalkthroughRouteDependencies): void;
export {};
