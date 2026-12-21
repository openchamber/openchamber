import type { AccountKeys } from '@/lib/account/storage';
import type { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

export const problemText = (t: T, state: AccountKeys['keys']): string | null => {
  switch (state) {
    case 'keys-unreadable': return t('settings.account.storage.problem.keysUnreadable');
    case 'revoked': return t('settings.account.storage.problem.revoked');
    case 'fork-detected': return t('settings.account.storage.problem.fork');
    case 'incarnation-changed': return t('settings.account.storage.problem.reset');
    case 'unsupported-format': return t('settings.account.storage.problem.update');
    default: return null;
  }
};
