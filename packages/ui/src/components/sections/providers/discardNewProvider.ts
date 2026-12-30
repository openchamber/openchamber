import { loadIntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { removeProviderFromConfig } from './providerSource';
import { removeProviderCredentials } from './provider-key-writes';

export async function discardNewProvider(providerId: string, directory: string | null, failureMessage: string, current: () => boolean) {
  const { integrations } = await loadIntegrationCatalog(directory);
  if (!current()) return null;
  await removeProviderCredentials(directory, integrations, providerId);
  if (!current()) return null;
  return removeProviderFromConfig(providerId, directory, failureMessage);
}
