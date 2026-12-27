import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';

export const AuthExpiredBanner: React.FC = () => {
  const { t } = useI18n();
  const authState = useAuthSessionStore((store) => store.state);
  const markReauthenticating = useAuthSessionStore((store) => store.markReauthenticating);

  if (authState !== 'expired') {
    return null;
  }

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[200] flex justify-center px-4"
      style={{ top: 'calc(var(--oc-mobile-header-top, 0px) + var(--oc-header-height, 56px) + 8px)' }}
    >
      <div
        role="alert"
        className="oc-glass-popover oc-glass-floating pointer-events-auto flex min-w-0 items-center gap-3 rounded-xl py-2 pe-2 ps-3"
      >
        <Icon name="lock" className="size-4 shrink-0 text-[var(--status-error)]" />
        <span className="min-w-0 typography-ui-label text-foreground">{t('sessionAuth.expired.banner')}</span>
        <Button size="sm" variant="outline" onClick={markReauthenticating}>
          {t('sessionAuth.expired.loginAction')}
        </Button>
      </div>
    </div>
  );
};
