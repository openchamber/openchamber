import { sourceControlProviderDescriptors } from './provider-descriptors.js';
import type { ProviderDescriptor } from './provider-contract.js';

export function normalizeSourceControlProviderInstance(
  provider: string, instance: string,
  descriptors: { get(id: string): Pick<ProviderDescriptor, 'instance'> | null } = sourceControlProviderDescriptors,
) {
  const input = typeof instance === 'string' ? instance.trim() : '';
  if (!input) throw new Error('Source control provider instance is required');
  const current = descriptors.get(provider);
  if (!current) throw new Error('Source control provider is unsupported');
  return current.instance.normalize(input);
}
