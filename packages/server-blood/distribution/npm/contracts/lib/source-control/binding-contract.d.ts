import type { SourceControlRepositoryBinding, SourceControlRepositoryContext } from './binding-types.js';
type StoredRemote = SourceControlRepositoryBinding['remotes'][number] extends infer Remote ? Remote extends unknown ? Omit<Remote, 'presentation' | 'inherited'> : never : never;
export type StoredBinding = Omit<SourceControlRepositoryBinding, 'remotes'> & {
    remotes: StoredRemote[];
};
export type BindingDraft = Omit<StoredBinding, 'repositoryId' | 'revision' | 'remotes' | 'auxiliary'> & {
    remotes: Array<SourceControlRepositoryContext['remotes'][number] & {
        mode: 'managed' | 'system' | 'anonymous';
        credentialId?: string | undefined;
        readiness: 'ready' | 'confirmation-required' | 'config-changed';
        inherited?: true;
        presentation?: CredentialPresentation;
    }>;
    auxiliary: Array<{
        kind: 'submodule' | 'lfs';
        endpoint: RepositoryEndpoint;
        mode: 'managed' | 'system' | 'anonymous';
        credentialId?: string;
        readiness: 'ready' | 'confirmation-required';
    }>;
};
type BindingCandidate = BindingDraft & {
    repositoryId: string;
    revision: number;
};
export type BindingStorageSnapshot = {
    version: 2;
    repositories: {
        [repositoryId: string]: {
            revision: number;
            binding: StoredBinding | null;
        };
    };
};
type RepositoryEndpoint = SourceControlRepositoryContext['remotes'][number]['fetch'];
type CredentialPresentation = NonNullable<SourceControlRepositoryBinding['remotes'][number] extends infer Remote ? Remote extends {
    mode: 'managed';
    presentation?: infer Presentation;
} ? Presentation : never : never>;
export declare const isSafeRepositoryEndpoint: (value: unknown) => value is RepositoryEndpoint;
export declare const bindingSummary: (binding: Pick<BindingDraft, 'providers' | 'remotes' | 'auxiliary'>) => SourceControlRepositoryBinding['state'];
export declare const parseBinding: (value: BindingCandidate) => StoredBinding;
export declare const parseBindingResponse: (value: SourceControlRepositoryBinding) => SourceControlRepositoryBinding;
export declare const parseBindingStore: (value: BindingStorageSnapshot) => BindingStorageSnapshot;
export declare const resolveBindingReadiness: <Binding extends BindingDraft>(binding: Binding, repository: SourceControlRepositoryContext) => Binding & {
    providers: (import("./binding-types.js").SourceControlProviderBinding & {
        readiness: 'ready' | 'confirmation-required' | 'account-unavailable' | 'config-changed';
        endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint | null;
    })[];
    remotes: Binding["remotes"][number][];
};
export {};
