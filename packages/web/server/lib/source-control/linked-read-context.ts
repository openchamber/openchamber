import { readContextError, requiredString } from './binding-input.js';
import { sourceControlProviderDescriptors } from './provider-descriptors.js';
import { isProviderId } from './provider-id.js';
import { normalizeSourceControlProviderInstance } from './provider-instance.js';
import type { RepositoryResolver } from './binding-service-contracts.js';
import type { ProviderReadContext, ReadContextRequest } from './provider-contract.js';

type ValidateReadContext = (input: ReadContextRequest) => Promise<ProviderReadContext>;

const invalidInput = (message: string) => readContextError('INVALID_SOURCE_CONTROL_READ_CONTEXT', message, 400);

const normalizeInstance = (provider: string, instance: string) => {
  try {
    return normalizeSourceControlProviderInstance(provider, instance);
  } catch {
    throw invalidInput('instance is invalid');
  }
};

export function createLinkedReadContextValidator({ validateBound, resolveRepository }: {
  validateBound: ValidateReadContext;
  resolveRepository: RepositoryResolver;
}): ValidateReadContext {
  return async (input) => {
    if (input.linked !== true || input.primaryRemote) return validateBound(input);
    const directory = requiredString(input.directory, 'directory', invalidInput);
    const provider = requiredString(input.provider, 'provider', invalidInput);
    if (!isProviderId(provider) || !sourceControlProviderDescriptors.has(provider)) throw invalidInput('Source control provider is invalid');
    const instance = normalizeInstance(provider, requiredString(input.instance, 'instance', invalidInput));
    const accountId = requiredString(input.accountId, 'accountId', invalidInput);
    const repository = await resolveRepository(directory);
    if (repository.supported && repository.remotes.length > 0) {
      throw readContextError('SOURCE_CONTROL_BINDING_CONTEXT_MISMATCH', 'This repository has remotes, so a linked read needs its binding', 409);
    }
    return {
      directory, provider, instance, accountId,
      repositoryId: repository.supported ? repository.repositoryId : '', bindingRevision: 0, primaryRemote: '',
    };
  };
}
