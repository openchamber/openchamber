import { binding } from '../../native.js';
import { githubDescriptor } from '../github/descriptor.js';
import { gitlabDescriptor } from '../gitlab/descriptor.js';
import { giteaDescriptor } from '../gitea/descriptor.js';
import { gerritDescriptor } from '../gerrit/descriptor.js';
import { forgejoDescriptor } from '../forgejo/descriptor.js';
import { EXTENSION_PROVIDER_PREFIX, isExtensionProviderId, isProviderId, isReservedProviderId } from './provider-id.js';
import type { ProviderDescriptor, PublicProviderDescriptor } from './provider-contract.js';

const defaults = [githubDescriptor, gitlabDescriptor, giteaDescriptor, gerritDescriptor, forgejoDescriptor];
export const builtInDefaultHosts = Object.freeze(new Set(defaults.flatMap(provider =>
  provider.instance.defaultInstances.map(host => new URL(host.includes('://') ? host : `https://${host}`).hostname))));

const validate = binding<(descriptor: ProviderDescriptor) => string | null>('git.invalidCapability');
const reserved = new Set(['binding', 'instances', 'providers', 'repository-context']);
function register(map: Map<string, ProviderDescriptor>, descriptor: ProviderDescriptor, extension: boolean) {
  const id = descriptor?.id;
  const valid = extension ? isExtensionProviderId(id) :
    isProviderId(id) && !isReservedProviderId(id) && !id.startsWith(EXTENSION_PROVIDER_PREFIX) && !reserved.has(id) && !map.has(id);
  if (!valid) throw new Error(`Source control provider id is invalid: ${String(id)}`);
  const invalid = validate(descriptor);
  if (invalid) throw new Error(`Source control provider ${id} has an invalid ${invalid}`);
  map.set(id, descriptor);
}

export function createProviderDescriptors(descriptors: readonly ProviderDescriptor[] = defaults) {
  const fixed = new Map<string, ProviderDescriptor>();
  const extensions = new Map<string, ProviderDescriptor>();
  for (const descriptor of descriptors) register(fixed, descriptor, false);
  const snapshot = () => Object.freeze([...fixed.values(), ...Array.from(extensions.keys()).sort().map(id => {
    const descriptor = extensions.get(id);
    if (!descriptor) throw new Error('Registered extension descriptor is missing');
    return descriptor;
  })]);
  let list = snapshot();
  return Object.freeze({
    get: (id: string) => fixed.get(id) ?? extensions.get(id) ?? null,
    has: (id: string) => fixed.has(id) || extensions.has(id),
    list: () => list,
    attachExtension(descriptor: ProviderDescriptor) {
      register(extensions, descriptor, true);
      list = snapshot();
    },
    detachExtension(id: string) {
      if (!extensions.delete(id)) return false;
      list = snapshot();
      return true;
    },
  });
}

export const sourceControlProviderDescriptors = createProviderDescriptors();
export const publicProviderDescriptor = binding<(descriptor: ProviderDescriptor, order: number,
  extension?: PublicProviderDescriptor['extension']) => PublicProviderDescriptor>('git.publishDescriptor');
