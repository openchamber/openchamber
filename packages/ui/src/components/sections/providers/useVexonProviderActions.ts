import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { loadIntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { useConfigStore } from '@/stores/useConfigStore';
import { refreshKnownProviderDirectories } from '@/stores/config/providers';
import { z } from 'zod';

const refreshAnswerSchema = z.object({
  error: z.string().optional(),
  models: z.array(z.unknown()).default([]),
});

interface VexonProviderActions {
  busy: boolean;
  reload: () => Promise<void>;
  findModels: () => Promise<void>;
}

export const useVexonProviderActions = ({
  directory,
  providerId,
}: {
  directory: string | null;
  providerId: string | null;
}): VexonProviderActions => {
  const { t } = useI18n();
  const [busy, setBusy] = React.useState(false);

  const reload = async () => {
    setBusy(true);
    try {
      useConfigStore.getState().invalidateProviderCache(directory);
      await loadIntegrationCatalog(directory);
      await refreshKnownProviderDirectories('vexon:reload');
      toast.success(t('settings.providers.vexonLocked.toast.reloaded'));
    } catch (error) {
      console.error('Failed to reload the Vexon provider:', error);
      toast.error(t('settings.providers.vexonLocked.toast.reloadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const findModels = async () => {
    if (!providerId) return;
    setBusy(true);
    try {
      const response = await runtimeFetch('/api/provider/presets/refresh-models', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerID: providerId }),
      });
      const payload = await response.json().catch(() => null);
      const parsed = refreshAnswerSchema.safeParse(payload);
      if (!response.ok) {
        throw new Error(parsed.data?.error ?? 'refresh_failed');
      }
      await useConfigStore.getState().loadProviders({
        directory: directory ?? undefined,
        source: 'settings:providers',
        fresh: true,
      });
      toast.success(t('settings.providers.vexonLocked.toast.modelsFound', {
        count: parsed.data?.models.length ?? 0,
      }));
    } catch (error) {
      console.error('Failed to find the Vexon models:', error);
      toast.error(error instanceof Error ? error.message : t('settings.providers.vexonLocked.toast.findFailed'));
    } finally {
      setBusy(false);
    }
  };

  return { busy, reload, findModels };
};
