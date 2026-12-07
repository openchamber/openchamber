import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { providerLogoUploadSupported, removeProviderLogo, uploadProviderLogo } from '@/lib/customProviderLogos';
import { useUIStore } from '@/stores/useUIStore';
import type { CustomProviderLogoPlan } from './custom-provider-form';

export function useLocalProviderLogoPlan() {
  const { t } = useI18n();
  const setCustomProviderLogo = useUIStore((state) => state.setCustomProviderLogo);
  const [logoBusyId, setLogoBusyId] = React.useState<string | null>(null);
  const applyLogoPlan = async (providerId: string, logoPlan: CustomProviderLogoPlan) => {
    if (logoPlan.kind === 'keep' || !providerLogoUploadSupported()) return;
    if (logoPlan.kind === 'remove' && !useUIStore.getState().customProviderLogos[providerId]) return;
    setLogoBusyId(providerId);
    try {
      if (logoPlan.kind === 'upload') {
        setCustomProviderLogo(providerId, await uploadProviderLogo(providerId, logoPlan.file));
      } else {
        await removeProviderLogo(providerId);
        setCustomProviderLogo(providerId, null);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      toast.error(logoPlan.kind === 'upload'
        ? t('settings.providers.page.logo.toast.uploadFailed', { reason })
        : t('settings.providers.page.logo.toast.removeFailed', { reason }));
    } finally {
      setLogoBusyId(null);
    }
  };

  return { logoBusyId, applyLogoPlan };
}
