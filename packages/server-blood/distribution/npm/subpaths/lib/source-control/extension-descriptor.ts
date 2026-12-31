import { binding } from '../../native.js';
import { extensionProviderId } from './provider-id.js';
import { builtInDefaultHosts } from './provider-descriptors.js';
import { normalizeOriginInstance } from './origin-instance.js';
type Build = typeof import('../../../contracts/lib/source-control/extension-descriptor.js').buildExtensionDescriptor;
type Input = Parameters<Build>[0];
const validate = binding<(origin: string, rules: Input['contribution']['instances'], label: string,
  hosts: typeof builtInDefaultHosts, defaults?: string[]) => string>('forges.extNormalize');
const descriptor = binding<(input: Input, id: string | null, defaults: () => string[] | string,
  normalize: (value: string) => string, origin: (value: string) => URL) => ReturnType<Build>>('forges.extDescriptor');
export const buildExtensionDescriptor: Build = input => {
  const { guestId, contribution } = input;
  let defaults: string[] | undefined;
  function normalize(value: string) {
    const { instances, label } = contribution;
    return validate(normalizeOriginInstance(value, { label }), instances, label, builtInDefaultHosts, defaults);
  }
  function read() {
    try {
      defaults = contribution.instances.defaultInstances.map(normalize);
      return defaults;
    } catch (error) { return error instanceof Error ? error.message : String(error); }
  }
  return descriptor(input, extensionProviderId(guestId), read, normalize, value => new URL(value));
};
