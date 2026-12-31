import type { SourceControlJsonObject } from '@openchamber/sdk';
import type { MutationContextInput } from '../source-control/binding-service-contracts.js';
import type { createGitLabResourceService } from './resources.js';
type Service = ReturnType<typeof createGitLabResourceService>;
type NumberedTarget = {
    projectId: string;
    number: number;
};
type NormalizedDismiss = {
    dismissed: boolean;
    digest: {
        dismissed: boolean;
    };
};
export declare const reviewDismissEntry: (invalidMutationContext: (message: string) => Error) => {
    kind: string;
    normalize: (input: SourceControlJsonObject, context: MutationContextInput) => NormalizedDismiss;
    perform: (service: Service, _normalized: NormalizedDismiss, resolved: {
        providerTarget: NumberedTarget;
    }) => Promise<{}>;
    reconcile: (service: Service, resolved: {
        providerTarget: NumberedTarget;
    }) => Promise<{
        state: string;
        result?: object;
    }>;
};
export declare const reviewDismissalEntries: <Entry extends {
    kind: string;
    normalize: (input: SourceControlJsonObject, context: MutationContextInput) => object;
}>(discard: Entry, invalidMutationContext: (message: string) => Error) => {
    '/pr/review/discard': Entry & {
        perform: (service: Service, _normalized: ReturnType<Entry['normalize']>, resolved: {
            providerTarget: NumberedTarget;
        }) => Promise<{}>;
        reconcile: () => {
            state: string;
        };
    };
    '/pr/review/dismiss': {
        kind: string;
        normalize: (input: SourceControlJsonObject, context: MutationContextInput) => NormalizedDismiss;
        perform: (service: Service, _normalized: NormalizedDismiss, resolved: {
            providerTarget: NumberedTarget;
        }) => Promise<{}>;
        reconcile: (service: Service, resolved: {
            providerTarget: NumberedTarget;
        }) => Promise<{
            state: string;
            result?: object;
        }>;
    };
};
export {};
