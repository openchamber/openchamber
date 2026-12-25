import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { Banner } from '@/components/ui/banner';
import { useI18n } from '@/lib/i18n';
import { usePluginStore as usePluginsStore } from '@/hooks/usePluginPageStore';
import type { PluginRuntimeTarget } from './pluginLoadState';
import { usePluginPackageUpdate, usePluginRuntimeStatus } from './usePluginRuntimeStatus';

interface PluginStatusBannerProps {
  target: PluginRuntimeTarget | null;
  name: string;
}

export const PluginStatusBanner: React.FC<PluginStatusBannerProps> = ({ target, name }) => {
  const { t } = useI18n();
  const status = usePluginRuntimeStatus(target);
  const packageUpdate = usePluginPackageUpdate(target);
  const loadRuntime = usePluginsStore((s) => s.loadRuntime);
  const updatePackage = usePluginsStore((s) => s.updatePackage);

  if (status.kind === 'loading') return null;

  if (status.kind === 'unknown') {
    return (
      <Banner
        icon="question"
        title={t('settings.plugins.status.unknown.title')}
        action={(
          <Button variant="outline" size="sm" onClick={() => void loadRuntime()}>
            {t('settings.plugins.status.retry')}
          </Button>
        )}
      >
        {t('settings.plugins.status.unknown.description')}
      </Banner>
    );
  }

  const { load, update } = status;
  const packageTarget = status.target.kind === 'package' ? status.target.target : null;
  const isUpdating = update === 'updating' || packageUpdate?.kind === 'running';

  const handleUpdate = async () => {
    if (!packageTarget) return;
    const ok = await updatePackage(packageTarget);
    if (ok) toast.success(t('settings.plugins.update.toast.done', { name }));
    else toast.error(t('settings.plugins.update.toast.failed', { name }));
  };

  const loadBlock = (() => {
    switch (load.kind) {
      case 'active':
        return (
          <p className="typography-meta flex items-center gap-1.5 text-muted-foreground">
            <Icon name="checkbox-circle" className="h-4 w-4 text-[var(--status-success)]" />
            {load.version
              ? t('settings.plugins.status.loadedVersion', { version: load.version })
              : t('settings.plugins.status.loaded')}
          </p>
        );
      case 'notReported':
        return (
          <Banner icon="time" title={t('settings.plugins.status.notReported.title')}>
            {t('settings.plugins.status.notReported.description')}
          </Banner>
        );
      case 'failed':
        return (
          <Banner tone="error" title={t('settings.plugins.status.failed.title')}>
            <p dir="ltr" className="font-mono whitespace-pre-wrap text-foreground">{load.error}</p>
            {load.ref ? <p className="mt-1">{t('settings.plugins.status.failed.ref', { ref: load.ref })}</p> : null}
          </Banner>
        );
    }
  })();

  const showUpdate = packageTarget !== null && (update !== 'none' || packageUpdate !== null);

  return (
    <div className="flex flex-col gap-3">
      {loadBlock}
      {showUpdate ? (
        <Banner
          tone="success"
          icon="arrow-up"
          title={t('settings.plugins.update.available.title')}
          action={(
            <Button variant="default" size="sm" onClick={() => void handleUpdate()} disabled={isUpdating} aria-busy={isUpdating}>
              <ButtonFeedback state={isUpdating ? 'pending' : null}>{t('settings.plugins.update.action')}</ButtonFeedback>
            </Button>
          )}
        >
          <p>{t('settings.plugins.update.available.description')}</p>
          {packageUpdate?.kind === 'failed' ? (
            <>
              <p className="mt-2 text-[var(--error-text)]">{t('settings.plugins.update.failed.title')}</p>
              <p className="mt-0.5 font-mono whitespace-pre-wrap text-foreground">{packageUpdate.error}</p>
            </>
          ) : null}
        </Banner>
      ) : null}
    </div>
  );
};
