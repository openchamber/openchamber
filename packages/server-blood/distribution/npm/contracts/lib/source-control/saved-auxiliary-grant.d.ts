import type { BindingDraft } from './binding-contract.js';
type AuxiliaryGrant = BindingDraft['auxiliary'][number];
export declare const credentialServesEndpoint: (credentialId: string, rawEndpoint: string) => boolean;
export declare function carriedOverAuxiliaryGrant(auxiliary: readonly AuxiliaryGrant[], kind: AuxiliaryGrant['kind'], rawEndpoint: string, derivedFromRemote: string | undefined): {
    kind: 'submodule' | 'lfs';
    endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint;
    mode: 'managed' | 'system' | 'anonymous';
    credentialId?: string;
    readiness: 'ready' | 'confirmation-required';
} | undefined;
export declare function savedAuxiliaryGrant(auxiliary: readonly AuxiliaryGrant[], kind: AuxiliaryGrant['kind'], rawEndpoint: string, derivedFromRemote: string | undefined): {
    kind: 'submodule' | 'lfs';
    endpoint: import("./binding-types.js").SourceControlRepositoryEndpoint;
    mode: 'managed' | 'system' | 'anonymous';
    credentialId?: string;
    readiness: 'ready' | 'confirmation-required';
} | null | undefined;
export {};
