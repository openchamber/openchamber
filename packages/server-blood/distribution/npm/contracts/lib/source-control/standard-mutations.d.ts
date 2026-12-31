import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { AccountIdentity, ProviderDescriptor } from './provider-contract.js';
import type { MutationContextInput } from './binding-service-contracts.js';
export interface StandardMutationInput {
    title?: string;
    body?: string | undefined;
    draft?: boolean;
    remote?: string;
    headRemote?: string;
    method?: string;
    verdict?: string;
    votes?: Record<string, number>;
    publishDrafts?: boolean;
    commentId?: string;
    state?: string;
    names?: string[];
    base?: string;
    expectedHeadSha?: string;
    reviewId?: string;
    message?: string;
    dismissed?: boolean;
    position?: ReturnType<typeof import('./review-position.js').reviewCommentPosition>;
    digest?: Record<string, SourceControlJson | undefined>;
    threadId?: string;
    resolved?: boolean;
}
export declare const isThreadId: (value: string) => boolean;
export declare function createStandardMutations(descriptor: ProviderDescriptor): Readonly<{
    routes: readonly string[];
    prepare: ({ route, input, context, actor, credential }: {
        route: string;
        input: SourceControlJsonObject;
        context: MutationContextInput;
        actor: AccountIdentity;
        credential: {
            accountId: string;
            credentialRevision: number;
        };
    }) => {
        kind: string;
        input: StandardMutationInput;
        digest: (target: SourceControlMutationTarget) => string;
    };
}>;
