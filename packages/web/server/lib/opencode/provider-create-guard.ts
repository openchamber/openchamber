export type ProviderCreateRefusal = { error: string; code: 'provider_disabled' | 'provider_key_shared' | 'provider_key_unknown' };

type LayerInfo = { exists: boolean };
type LayerSources = { user: LayerInfo; project: LayerInfo; custom: LayerInfo };
type ProviderCreateRequest = {
  providerId: string;
  scope: 'user' | 'project' | 'custom';
  sources: LayerSources;
  disabledProviders: readonly string[];
  hasSavedCredential: (providerId: string) => Promise<boolean>;
};

export const isNewProvider = ({ user, project, custom }: LayerSources) => !user.exists && !project.exists && !custom.exists;

export async function refuseProviderCreate({
  providerId, scope, sources, disabledProviders, hasSavedCredential,
}: ProviderCreateRequest): Promise<ProviderCreateRefusal | null> {
  if (sources[scope].exists) return null;
  if (scope === 'project' && disabledProviders.includes(providerId)) {
    return { code: 'provider_disabled', error: `Provider ${providerId} is disabled in every project. Enable it first or use another ID.` };
  }
  if (!isNewProvider(sources)) return null;
  try {
    return await hasSavedCredential(providerId)
      ? { code: 'provider_key_shared', error: `An API key or sign-in is already saved for ${providerId}. Use another ID.` }
      : null;
  } catch (error) {
    console.error('Failed to check saved provider credentials:', error);
    return { code: 'provider_key_unknown', error: 'Could not check the saved API keys. Try again.' };
  }
}
