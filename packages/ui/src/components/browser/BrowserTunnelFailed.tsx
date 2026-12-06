import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { spaceIdOfLocation } from '@/lib/locations/location';
import { tunnelFailedHintKey, useMachineNameOf } from './previewPlaceHints';

export const BrowserTunnelFailed: React.FC<{ directory: string; url: string; onlyOnHub?: string | null; onRetry?: () => void }> = ({ directory, url, onlyOnHub, onRetry }) => {
  const { t } = useI18n();
  const machine = useMachineNameOf(directory);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background p-6 text-center">
      {spaceIdOfLocation(directory) !== null ? (
        <Icon name="instance" className="size-8 text-muted-foreground opacity-70" aria-hidden="true" />
      ) : null}
      {onlyOnHub ? (
        <>
          <span className="typography-ui-header text-foreground">{t('contextPanel.browser.machinePreviewOnlyOnHub.title', { machine: machine ?? '' })}</span>
          <span className="typography-micro text-muted-foreground">{t('contextPanel.browser.machinePreviewOnlyOnHub.hint', { hub: onlyOnHub })}</span>
        </>
      ) : (
        <>
          <span className="typography-ui-header text-foreground">{t('contextPanel.browser.tunnelFailed')}</span>
          <span className="typography-micro text-muted-foreground">{t(tunnelFailedHintKey(directory), { url, machine: machine ?? '' })}</span>
        </>
      )}
      {onRetry && !onlyOnHub ? (
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={onRetry}>
          {t('contextPanel.preview.actions.retry')}
        </Button>
      ) : null}
    </div>
  );
};
