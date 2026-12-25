import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useI18n } from '@/lib/i18n';
import { updateDesktopSettings } from '@/lib/persistence';
import { providerLogoUploadSupported, removeProviderLogo } from '@/lib/customProviderLogos';
import { loadIntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { useUIStore } from '@/stores/useUIStore';
import { checkMachineProviderRemoval, removeProviderFromConfig, type ProviderSources } from './providerSource';
import { removeProviderCredentials } from './provider-key-writes';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { writeMachineProviderIcon } from '@/lib/customProviderIcons';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

interface ProviderPageActionsProps {
  providerId: string;
  providerName: string;
  removableFrom: ProviderSources | null;
  directory: string | null;
  onEdit: (() => void) | null;
  onDisable: (() => void) | null;
  toggleLockReason?: string;
  onRemoveSettled: (removed: boolean) => void;
}

async function clearProviderAppearance(providerId: string) {
  const ui = useUIStore.getState();
  try {
    if (ui.customProviderIcons[providerId]) {
      const icons = { ...ui.customProviderIcons };
      delete icons[providerId];
      await updateDesktopSettings({ customProviderIcons: icons });
      ui.setCustomProviderIcon(providerId, null);
    }
    if (ui.customProviderLogos[providerId] && providerLogoUploadSupported()) {
      await removeProviderLogo(providerId);
      ui.setCustomProviderLogo(providerId, null);
    }
  } catch (error) {
    console.warn('[providers] could not clear the removed provider\'s icon or logo:', error);
  }
}

export const ProviderPageActions: React.FC<ProviderPageActionsProps> = ({
  providerId, providerName, removableFrom, directory, onEdit, onDisable, onRemoveSettled, toggleLockReason,
}) => {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const [removing, setRemoving] = React.useState(false);

  const remove = async (sources: ProviderSources) => {
    const current = captureRuntimeInstance();
    const machine = directory && nodeIdOfLocation(directory);
    const checkoutOnly = machine && !directory?.endsWith('@settings');
    const files = (checkoutOnly ? [sources.project] : [sources.custom, sources.project, sources.user])
      .flatMap((source) => (source?.exists && source.path ? [source.path] : []));
    const confirmed = await confirm({
      title: t('settings.providers.remove.confirm.title', { provider: providerName }),
      message: t('settings.providers.remove.confirm.message', { files: files.join('\n') }),
      action: t('settings.providers.remove.confirm.action'),
      destructive: true,
    });
    if (!confirmed || !current()) return;

    setRemoving(true);
    let removed = false;
    try {
      if (machine && directory) {
        await checkMachineProviderRemoval(providerId, directory, t('settings.providers.remove.toast.failed', { provider: providerName }));
      } else {
        const { integrations } = await loadIntegrationCatalog(directory);
        if (!current()) return;
        await removeProviderCredentials(directory, integrations, providerId);
      }
      if (!current()) return;
      removed = await removeProviderFromConfig(
        providerId,
        directory,
        t('settings.providers.remove.toast.failed', { provider: providerName }),
      );
      if (removed) {
        if (!current()) return;
        if (machine && directory && !checkoutOnly) {
          const cleanup = await Promise.allSettled([removeProviderLogo(providerId, directory), writeMachineProviderIcon(directory, providerId, null)]);
          const labels = [t('settings.providers.page.logo.title'), t('settings.providers.page.custom.field.icon.label')];
          const failed = labels.filter((_, i) => cleanup[i].status === 'rejected');
          if (failed.length) throw new Error(`${t('settings.providers.remove.toast.removed', { provider: providerName })}: ${failed.join(', ')}`);
        } else if (!machine) await clearProviderAppearance(providerId);
        toast.success(t('settings.providers.remove.toast.removed', { provider: providerName }));
      } else {
        toast.error(t('settings.providers.remove.toast.notInConfig', { provider: providerName }));
      }
    } catch (error) {
      console.error('Failed to remove provider:', error);
      toast.error(error instanceof Error && error.message
        ? error.message
        : t('settings.providers.remove.toast.failed', { provider: providerName }));
    } finally {
      setRemoving(false);
      onRemoveSettled(removed);
    }
  };

  return (
    <div className="flex items-center gap-1">
      {onEdit ? (
        <Button variant="outline" size="sm" onClick={onEdit}>
          {t('settings.providers.page.actions.edit')}
        </Button>
      ) : null}
      {onDisable ? (
        <Button
          variant="outline"
          size="sm"
          disabled={Boolean(toggleLockReason)}
          title={toggleLockReason ?? t('settings.providers.disabled.disableHint')}
          onClick={onDisable}
        >
          {t('settings.providers.disabled.disable')}
        </Button>
      ) : null}
      {removableFrom ? (
        <Button
          variant="outline"
          size="sm"
          title={t('settings.providers.remove.hint')}
          aria-busy={removing}
          disabled={removing}
          onClick={() => void remove(removableFrom)}
        >
          <ButtonFeedback state={removing ? 'pending' : null}>{t('settings.providers.remove.action')}</ButtonFeedback>
        </Button>
      ) : null}
      {dialog}
    </div>
  );
};
