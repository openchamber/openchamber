import * as React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Banner } from '@/components/ui/banner';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useExternalOpenCodePlugin } from '@/hooks/useExternalOpenCodePlugin';

export const ExternalOpenCodePluginBanner: React.FC<{ refreshKey?: number }> = ({ refreshKey = 0 }) => {
  const { t } = useI18n();
  const {
    status,
    busy,
    justAddedPath,
    copyPath,
    addToGlobalConfig,
    removeFromGlobalConfig,
  } = useExternalOpenCodePlugin(refreshKey);

  if (!status || status.delivery === 'file' || status.delivery === 'restart') {
    return null;
  }

  if (status.delivery === 'remote') {
    return <Banner tone="info" className="max-w-[44rem]">{t('settings.openchamber.externalPlugin.remote')}</Banner>;
  }

  const registeredPath = justAddedPath ?? (status.inGlobalConfig ? status.globalConfigPath : null);
  if (registeredPath === null && status.loadedInDirectory === true) {
    return null;
  }
  const notLoaded = !justAddedPath && registeredPath !== null && status.loadedInDirectory === false;
  const message = justAddedPath
    ? t('settings.openchamber.externalPlugin.added', { path: justAddedPath })
    : notLoaded
      ? t('settings.openchamber.externalPlugin.notLoaded', { path: registeredPath })
      : registeredPath
        ? t('settings.openchamber.externalPlugin.inGlobal', { path: registeredPath })
        : t('settings.openchamber.externalPlugin.notice');

  return (
    <Banner
      tone={notLoaded ? 'warning' : 'info'}
      className="max-w-[44rem]"
      action={
        registeredPath ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void removeFromGlobalConfig()}
          >
            <ButtonFeedback state={busy ? 'pending' : null}>{t('settings.openchamber.externalPlugin.remove')}</ButtonFeedback>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void addToGlobalConfig()}
          >
            <ButtonFeedback state={busy ? 'pending' : null}>{t('settings.openchamber.externalPlugin.add')}</ButtonFeedback>
          </Button>
        )
      }
    >
      <p>{message}</p>
      {status.pluginPath ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <code dir="ltr" className="min-w-0 flex-1 break-all font-mono text-muted-foreground">
            {status.pluginPath}
          </code>
          <Button type="button" size="sm" variant="ghost" onClick={() => void copyPath()}>
            <Icon name="file-copy" className="size-3.5" />
            {t('settings.openchamber.externalPlugin.copyPath')}
          </Button>
        </div>
      ) : null}
    </Banner>
  );
};
