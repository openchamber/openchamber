import { createOAuthFlowRegistry } from './oauth-flow-registry.js';
import type { SourceControlJson } from '@openchamber/sdk';
import type { RequestHandler, Router } from '../shared/http-contracts.js';
import type { ProviderDescriptor, ProviderMutationContext, ProviderReadContext, ReadContextRequest } from './provider-contract.js';
import type { createMutationExecutor } from './mutation-executor.js';
import type { MutationRecord } from './mutation-storage.js';
import type { RegisteredMutationInput, RegisteredProvider, createSourceControlProviders } from './provider-registry.js';
import type { LiveSummariesResult, TrackedItemReaderOptions } from '../tracked-items/contracts.js';
import type { ChangeRequestFileInput, ChangeRequestReadInput } from '../walkthrough/pull-request.js';
import type { SourceRequest } from '../git/network-execution-contracts.js';
type LiveSummariesInput = Parameters<NonNullable<TrackedItemReaderOptions['readLiveSummaries']>>[0];
type RegisteredMutations = NonNullable<RegisteredProvider['mutations']>;
type ResolvedMutation = Awaited<ReturnType<RegisteredMutations['resolveTarget']>>;
interface MutationNotice {
    context: ProviderMutationContext;
    kind: string;
    input: RegisteredMutationInput;
}
export interface ProviderRouteOptions {
    providers: ReturnType<typeof createSourceControlProviders>;
    validateReadContext?: ((input: ReadContextRequest) => Promise<ProviderReadContext>) | undefined;
    validateMutationContext?: ((input: SourceControlJson) => Promise<ProviderMutationContext>) | undefined;
    mutationExecutor?: Pick<ReturnType<typeof createMutationExecutor>, 'read' | 'execute'> | undefined;
    onMutationSucceeded?: ((notice: MutationNotice & {
        record: MutationRecord;
        replayed: boolean;
    }) => void | Promise<void>) | undefined;
    onMutationStarting?: ((notice: MutationNotice & {
        target: ResolvedMutation['target'];
    }) => (() => void) | null | undefined) | undefined;
    oauthFlowRegistry?: ReturnType<typeof createOAuthFlowRegistry> | undefined;
}
export declare function registerProviderRoutes(app: Router, { providers, validateReadContext, validateMutationContext, mutationExecutor, onMutationSucceeded, onMutationStarting, oauthFlowRegistry, }: ProviderRouteOptions): Readonly<{
    mountExtension: (descriptor: ProviderDescriptor) => void;
    unmountExtension: (id: string) => void;
    extensionDispatcher: RequestHandler;
    invalidateBranchStatus: ({ directory, branch }: {
        directory: string;
        branch: string;
    }) => void;
    readLiveSummaries: ({ provider, instance, accountId, refs, issueRefs, discussionRefs, details }: LiveSummariesInput) => Promise<LiveSummariesResult>;
    readChangeRequestPatch: ({ context, number, sourceRepo, revision }: ChangeRequestReadInput) => Promise<import("./provider-contract.js").Json>;
    readChangeRequestFile: ({ context, number, sourceRepo, path, previousPath, status, revision, binary }: ChangeRequestFileInput) => Promise<import("./provider-contract.js").Json>;
    readChangeRequestHead: (input: {
        context?: ReadContextRequest | undefined;
        number: number;
    }) => Promise<{
        project: {
            id: string;
            owner: string;
            name: string;
        };
        headSha: string;
        headBranch: string;
        headOwner: string;
    }>;
    resolveChangeRequestSource: (input: SourceRequest) => Promise<any>;
}>;
export {};
