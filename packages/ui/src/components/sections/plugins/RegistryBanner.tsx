import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { Banner } from '@/components/ui/banner';
import { useI18n } from '@/lib/i18n';
import { usePluginStore as usePluginsStore } from '@/hooks/usePluginPageStore';

interface RegistryBannerProps {
  entryId: string;
  registryKey: string;
}

export const RegistryBanner: React.FC<RegistryBannerProps> = ({ entryId, registryKey }) => {
  const { t } = useI18n();
  const info = usePluginsStore((s) => s.registryInfo[registryKey]);
  const updateToLatest = usePluginsStore((s) => s.updateToLatest);

  const [isUpdating, setIsUpdating] = React.useState(false);

  if (!info) return null;

  if (info.kind === 'npm-ok') {
    if (!info.hasUpdate || !info.latestVersion) return null;

    const latest = info.latestVersion;
    const current = info.currentVersion ?? '';

    const handleUpdate = async () => {
      setIsUpdating(true);
      try {
        const result = await updateToLatest(entryId);
        if (result.ok) {
          toast.success(
            t('settings.plugins.toast.updatedToLatest', { version: latest }),
          );
        } else {
          toast.error(t('settings.plugins.toast.refreshFailed'));
        }
      } finally {
        setIsUpdating(false);
      }
    };

    return (
      <Banner
        tone="success"
        icon="arrow-up"
        title={t('settings.plugins.registry.banner.updateAvailable.title')}
        action={(
          <Button variant="default" size="sm" onClick={() => void handleUpdate()} aria-busy={isUpdating} disabled={isUpdating}>
            <ButtonFeedback state={isUpdating ? 'pending' : null}>{t('settings.plugins.registry.banner.updateAvailable.action', { latest })}</ButtonFeedback>
          </Button>
        )}
      >
        {t('settings.plugins.registry.banner.updateAvailable.description', { current, latest })}
      </Banner>
    );
  }

  if (info.kind === 'path-ok') return null;
  if (info.kind === 'git-ok') return null;

  if (info.kind === 'npm-network') {
    return <Banner icon="cloud-off">{t('settings.plugins.registry.badge.network.tooltip')}</Banner>;
  }

  const isWarning = info.kind === 'path-unreadable';

  const description = (() => {
    switch (info.kind) {
      case 'npm-missing-version':
        return t('settings.plugins.registry.banner.invalid.missingVersion');
      case 'npm-missing-package':
        return t('settings.plugins.registry.banner.invalid.missingPackage');
      case 'npm-malformed':
        return t('settings.plugins.registry.banner.invalid.malformed');
      case 'path-missing':
        return t('settings.plugins.registry.banner.invalid.pathMissing');
      case 'path-unreadable':
        return t('settings.plugins.registry.banner.invalid.pathUnreadable');
    }
  })();

  return (
    <Banner tone={isWarning ? 'warning' : 'error'} title={t('settings.plugins.registry.banner.invalid.title')}>
      {description}
    </Banner>
  );
};
