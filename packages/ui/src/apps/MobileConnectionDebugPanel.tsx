import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { copyTextToClipboard } from '@/lib/clipboard';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from '@/components/ui/mobileHeader';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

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
    <div className="oc-side-safe-area oc-window-top fixed inset-0 z-[70] flex flex-col bg-background pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))] pt-[var(--oc-mobile-header-top)] text-foreground">
      <div className={cn(MOBILE_HEADER_CLASS, 'border-b border-edge')}>
        <h2 className={cn('min-w-0 flex-1 truncate px-1', MOBILE_HEADER_TITLE_CLASS)}>{t('mobile.connectionDebug.title')}</h2>
        <Button type="button" variant="outline" size="sm" onClick={handleCopy} disabled={entries.length === 0}>
          <ButtonFeedback state={copied ? 'success' : null}>
            <Icon name="file-copy" className="size-4" />
            {t('mobile.connectionDebug.copy')}
          </ButtonFeedback>
        </Button>
        <span role="status" className="sr-only">{copied ? t('mobile.connectionDebug.copied') : ''}</span>
        <button type="button" className={MOBILE_HEADER_BUTTON_CLASS} aria-label={t('mobile.connectionDebug.close')} onClick={onClose}>
          <Icon name="close" className="size-5" />
        </button>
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
