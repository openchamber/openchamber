import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';

import { formatMobileConnectDebugEntry, getMobileConnectDebugEntries, getMobileConnectDebugText } from './mobileConnectionDebug';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

export const MobileConnectionDebugPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useI18n();
  const [copied, setCopied] = React.useState(false);
  const entries = React.useMemo(() => getMobileConnectDebugEntries(), []);

  const handleCopy = React.useCallback(() => {
    void copyTextToClipboard(getMobileConnectDebugText()).then((result) => {
      if (!result.ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }, []);

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-background pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))] pt-[var(--safe-area-inset-top,env(safe-area-inset-top,0px))] text-foreground">
      <div className="flex items-center justify-between gap-2 border-b border-edge px-4 py-2.5">
        <h2 className="min-w-0 truncate typography-ui-label text-foreground">{t('mobile.connectionDebug.title')}</h2>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={handleCopy} disabled={entries.length === 0}>
            <ButtonFeedback state={copied ? 'success' : null}>
              <Icon name="file-copy" className="size-4" />
              {t('mobile.connectionDebug.copy')}
            </ButtonFeedback>
          </Button>
          <span role="status" className="sr-only">{copied ? t('mobile.connectionDebug.copied') : ''}</span>
          <Button type="button" variant="ghost" size="icon" aria-label={t('mobile.connectionDebug.close')} onClick={onClose}>
            <Icon name="close" className="size-[18px]" />
          </Button>
        </div>
      </div>
      <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-4 py-3" disableHorizontal>
        {entries.length === 0 ? (
          <p className="typography-small text-muted-foreground">{t('mobile.connectionDebug.empty')}</p>
        ) : (
          <pre className="whitespace-pre-wrap break-words typography-code text-muted-foreground">
            {entries.map(formatMobileConnectDebugEntry).join('\n')}
          </pre>
        )}
      </ScrollableOverlay>
    </div>
  );
};
