import { binding } from '../../native.js';
import { readContextError, requiredString } from './binding-input.js';
import { sourceControlProviderDescriptors } from './provider-descriptors.js';
import { isProviderId } from './provider-id.js';
import { normalizeSourceControlProviderInstance } from './provider-instance.js';
type Factory = typeof import('../../../contracts/lib/source-control/linked-read-context.js').createLinkedReadContextValidator;
type Context = Awaited<ReturnType<ReturnType<Factory>>>;
const invalid = (message: string) => readContextError('INVALID_SOURCE_CONTROL_READ_CONTEXT', message, 400);
const providerExists = (id: string) => isProviderId(id) && sourceControlProviderDescriptors.has(id);
function normalize(provider: string, instance: string) {
  try { return normalizeSourceControlProviderInstance(provider, instance); }
  catch { throw invalid('instance is invalid'); }
}
const linked = binding<(input: Parameters<ReturnType<Factory>>[0], required: typeof requiredString, error: typeof invalid,
  exists: typeof providerExists, instance: typeof normalize) => Pick<Context, 'directory' | 'provider' | 'instance' | 'accountId'> | null>('forges.linked');
export const createLinkedReadContextValidator: Factory = ({ validateBound, resolveRepository }) => async input => {
  const context = linked(input, requiredString, invalid, providerExists, normalize);
  if (!context) return validateBound(input);
  const repo = await resolveRepository(context.directory);
  if (repo.supported && repo.remotes.length) throw readContextError('SOURCE_CONTROL_BINDING_CONTEXT_MISMATCH',
    'This repository has remotes, so a linked read needs its binding', 409);
  return { ...context, repositoryId: repo.supported ? repo.repositoryId : '', bindingRevision: 0, primaryRemote: '' };
};
