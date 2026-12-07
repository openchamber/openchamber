import type { AccountRequestError } from '@/lib/account/backend';
import type { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

export const accountFailureMessage = (t: T, reason: AccountRequestError) => {
  switch (reason.kind) {
    case 'not_enabled':
      return t('settings.account.toast.notEnabled');
    case 'unreachable':
      return t('settings.account.toast.unreachable');
    case 'unavailable':
      return t('settings.account.toast.unavailable');
    case 'failed':
      return reason.message ?? t('settings.account.toast.failed');
  }
};
