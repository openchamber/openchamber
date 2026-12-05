import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { isDesktopShell } from '@/lib/desktop';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { useAccountLoginError } from '@/hooks/useAccountLoginError';

const ERROR_KEYS = {
  expired: 'sessionAuth.account.error.expired',
  cancelled: 'sessionAuth.account.error.cancelled',
  not_owner: 'sessionAuth.account.error.notOwner',
  rejected: 'sessionAuth.account.error.rejected',
  unavailable: 'sessionAuth.account.error.unavailable',
} as const;

type KnownError = keyof typeof ERROR_KEYS;

const isKnownError = (value: string): value is KnownError => Object.hasOwn(ERROR_KEYS, value);

const startAccountSignIn = () => {
  const { pathname, search, hash } = window.location;
  window.location.assign(`/auth/account/start?return=${encodeURIComponent(`${pathname}${search}${hash}`)}`);
};

export const AccountSignIn: React.FC<{ available: boolean }> = ({ available }) => {
  const { t } = useI18n();
  const error = useAccountLoginError();
  const offered = available && !isDesktopShell() && !getRuntimeApiBaseUrl();

  if (!offered && !error) return null;

  return (
    <div className="flex w-full flex-col gap-2">
      {offered && (
        <Button type="button" variant="outline" className="w-full" onClick={startAccountSignIn}>
          <Icon name="user" className="h-4 w-4" />
          <span>{t('sessionAuth.account.signIn')}</span>
        </Button>
      )}
      {error && (
        <p role="alert" className="typography-meta text-center text-destructive">
          {t(isKnownError(error) ? ERROR_KEYS[error] : 'sessionAuth.account.error.failed')}
        </p>
      )}
    </div>
  );
};
