import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import type { MutationContextInput } from '../source-control/binding-service-contracts.js';
import type { createGitLabResourceService } from './resources.js';
type Service = ReturnType<typeof createGitLabResourceService>;
type NumberedTarget = {
    projectId: string;
    number: number;
};
type Resolved = {
    providerTarget: NumberedTarget;
    target: SourceControlMutationTarget;
};
type RequestText = (value: SourceControlJson | undefined) => string;
type InvalidMutationContext = (message: string) => Error;
type Outcome = {
    state: string;
    result?: object;
};
type DigestInput = {
    digest: Record<string, SourceControlJson | undefined>;
};
export type ChangeRequestWriteInputs = {
    '/pr/base': DigestInput & {
        base: string;
    };
    '/pr/rebase': DigestInput & {
        expectedHeadSha: string;
    };
};
export type ChangeRequestWriteRoute = keyof ChangeRequestWriteInputs;
export declare const changeRequestBaseEntry: (requestText: RequestText, invalidMutationContext: InvalidMutationContext) => {
    kind: string;
    normalize: (input: SourceControlJsonObject, context: MutationContextInput) => {
        base: string;
        digest: {
            base: string;
        };
    };
    perform: (service: Pick<Service, 'setChangeRequestBase'>, normalized: {
        base: string;
    }, resolved: Resolved) => Promise<{}>;
    reconcile: (service: Pick<Service, 'reconcileChangeRequestBase'>, resolved: Resolved, normalized: {
        base: string;
    }) => Promise<{
        state: string;
        result?: object;
    }>;
};
export declare const changeRequestRebaseEntry: (requestText: RequestText, invalidMutationContext: InvalidMutationContext) => {
    kind: string;
    normalize: (input: SourceControlJsonObject, context: MutationContextInput) => {
        expectedHeadSha: string;
        digest: {
            expectedHeadSha: string;
        };
    };
    perform: (service: Pick<Service, 'rebaseChangeRequest'>, normalized: DigestInput & {
        expectedHeadSha: string;
    }, resolved: Resolved) => Promise<{}>;
    reconcile: (service: Pick<Service, 'reconcileRebaseMutation'>, resolved: Resolved) => Outcome | Promise<Outcome>;
};
export declare const changeRequestWriteEntries: (requestText: RequestText, invalidMutationContext: InvalidMutationContext) => {
    '/pr/base': {
        kind: string;
        normalize: (input: SourceControlJsonObject, context: MutationContextInput) => {
            base: string;
            digest: {
                base: string;
            };
        };
        perform: (service: Pick<Service, 'setChangeRequestBase'>, normalized: {
            base: string;
        }, resolved: Resolved) => Promise<{}>;
        reconcile: (service: Pick<Service, 'reconcileChangeRequestBase'>, resolved: Resolved, normalized: {
            base: string;
        }) => Promise<{
            state: string;
            result?: object;
        }>;
    };
    '/pr/rebase': {
        kind: string;
        normalize: (input: SourceControlJsonObject, context: MutationContextInput) => {
            expectedHeadSha: string;
            digest: {
                expectedHeadSha: string;
            };
        };
        perform: (service: Pick<Service, 'rebaseChangeRequest'>, normalized: DigestInput & {
            expectedHeadSha: string;
        }, resolved: Resolved) => Promise<{}>;
        reconcile: (service: Pick<Service, 'reconcileRebaseMutation'>, resolved: Resolved) => Outcome | Promise<Outcome>;
    };
};
export {};
