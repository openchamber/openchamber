import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useDirectProxyExpirySubscriptions } from '@/hooks/useDirectProxyExpirySubscriptions';
import { useDirectProxyExpiryStore } from '@/lib/direct-proxy-expiry';
import { startDirectProxySignIn } from '@/lib/direct-proxy-sign-in';
import { useI18n } from '@/lib/i18n';

export const DirectProxyExpiryBanner: React.FC = () => {
  const { t } = useI18n();
  const hostId = useDirectProxyExpiryStore((state) => state.hostId);
  const dismiss = useDirectProxyExpiryStore((state) => state.dismiss);
  useDirectProxyExpirySubscriptions(hostId);

  if (!hostId) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[9999] flex justify-center px-4"
      style={{ top: 'calc(var(--oc-header-height, 56px) + 8px)' }}
    >
      <div
        role="status"
        className="oc-glass-popover oc-glass-floating pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg px-3 py-2"
      >
        <Icon name="shield-keyhole" className="size-4 flex-shrink-0" style={{ color: 'var(--status-warning)' }} />
        <span className="typography-ui-label text-foreground">{t('directProxy.state.expired')}</span>
        <Button size="xs" variant="outline" onClick={() => void startDirectProxySignIn(hostId)} className="normal-case">
          {t('directProxy.action.signInAgain')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          onClick={dismiss}
          aria-label={t('directProxy.expiry.dismiss')}
          className="normal-case"
        >
          <Icon name="close" className="size-4" />
        </Button>
      </div>
    </div>
  );
};
