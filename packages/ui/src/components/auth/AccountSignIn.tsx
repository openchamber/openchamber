import React from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { isDesktopShell } from '@/lib/desktop';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { accountSignInUrl, isTerminalProblem } from '@/lib/account/browserLogin';
import { browserKeysSupported } from '@/lib/account/browserKeys';
import { useAccountLoginError } from '@/hooks/useAccountLoginError';
import { useAccountBrowserStep } from '@/hooks/useAccountBrowserStep';
import { AccountBrowserStep } from './AccountBrowserStep';
import { parseAccountLoginStatus, problemKey } from './accountSignInText';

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
  void accountSignInUrl(`${pathname}${search}${hash}`).then((url) => window.location.assign(url));
};

export const AccountSignIn: React.FC<{ reported: { available?: boolean; ended?: string } | undefined; tunnel: boolean }> = ({ reported, tunnel }) => {
  const { t } = useI18n();
  const status = parseAccountLoginStatus(reported);
  const error = useAccountLoginError();
  const step = useAccountBrowserStep(status.browserRemoved);
  const offered = status.available && !isDesktopShell() && !getRuntimeApiBaseUrl();

  if (step.view && !isTerminalProblem(step.view)) return <AccountBrowserStep step={step} tunnel={tunnel} />;

  const problem = step.view?.kind === 'problem' ? t(problemKey(step.view.reason, tunnel)) : null;
  const message = problem
    ?? (status.browserRemoved ? t('sessionAuth.account.browser.problem.removed') : null)
    ?? (error ? t(isKnownError(error) ? ERROR_KEYS[error] : 'sessionAuth.account.error.failed') : null);

  if (!offered && !message) return null;

  const supported = browserKeysSupported();

  return (
    <div className="flex w-full flex-col gap-2">
      {offered && !supported && (
        <p className="typography-meta text-center text-muted-foreground">{t('sessionAuth.account.needsSecureOrigin')}</p>
      )}
      {offered && supported && (
        <Button type="button" variant="outline" className="w-full" onClick={startAccountSignIn}>
          <Icon name="user" className="h-4 w-4" />
          <span>{t('sessionAuth.account.signIn')}</span>
        </Button>
      )}
      {message && (
        <p role="alert" className="typography-meta text-center text-destructive">{message}</p>
      )}
    </div>
  );
};
