import { isNewProvider, refuseProviderCreate, type ProviderCreateRefusal } from '../../web/server/lib/opencode/provider-create-guard.js';
import { getProviderAuth } from './opencodeAuth';
import { getProviderSources, readConfigLayers, upsertProviderConfig } from './opencodeConfig';

type ProviderSaveResult =
  | { ok: true; created: boolean; result: ReturnType<typeof upsertProviderConfig> }
  | { ok: false; refusal: { error: string; code?: ProviderCreateRefusal['code'] } };

type ProviderSave = {
  providerId: string;
  config: unknown;
  workingDirectory?: string;
  scope: 'user' | 'project' | 'custom';
  hasCredential?: boolean;
};

export const createProvider = async ({ providerId, config, workingDirectory, scope, hasCredential }: ProviderSave): Promise<ProviderSaveResult> => {
  try {
    const disabled = readConfigLayers(workingDirectory).userConfig.disabled_providers;
    const sources = getProviderSources(providerId, workingDirectory);
    const refusal = await refuseProviderCreate({
      providerId,
      scope,
      sources,
      disabledProviders: Array.isArray(disabled) ? disabled : [],
      hasSavedCredential: async (id) => Boolean(await getProviderAuth(id)),
    });
    if (refusal) return { ok: false, refusal };
    const hasStoredAuth = hasCredential === true || Boolean(await getProviderAuth(providerId));
    return { ok: true, created: isNewProvider(sources), result: upsertProviderConfig(providerId, config, workingDirectory, scope, { hasStoredAuth }) };
  } catch (error) {
    return { ok: false, refusal: { error: error instanceof Error ? error.message : String(error) } };
  }
};
