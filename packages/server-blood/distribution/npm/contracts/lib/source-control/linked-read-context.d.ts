import type { RepositoryResolver } from './binding-service-contracts.js';
import type { ProviderReadContext, ReadContextRequest } from './provider-contract.js';
type ValidateReadContext = (input: ReadContextRequest) => Promise<ProviderReadContext>;
export declare function createLinkedReadContextValidator({ validateBound, resolveRepository }: {
    validateBound: ValidateReadContext;
    resolveRepository: RepositoryResolver;
}): ValidateReadContext;
export {};
