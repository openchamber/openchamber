import type { AccountKeys, SyncStatus } from '@/lib/account/storage';
import type { useI18n } from '@/lib/i18n';

type T = ReturnType<typeof useI18n>['t'];

type StatusLine = { text: string; tone: 'muted' | 'error' | 'warning'; busy: boolean };

export const syncStatusLine = (t: T, locale: string, sync: SyncStatus | null, needsChoice: boolean): StatusLine => {
  const status = sync?.status;
  if (!status) return { text: t('settings.account.storage.status.notStarted'), tone: 'muted', busy: false };
  if (needsChoice) return { text: t('settings.account.storage.status.needsChoice'), tone: 'warning', busy: false };
  if (status.state === 'syncing') return { text: t('settings.account.storage.status.syncing'), tone: 'muted', busy: true };
  const failed = Object.values(status.namespaces).find((namespace) => namespace.state === 'error' && namespace.error);
  if (failed?.error) return { text: t('settings.account.storage.status.error', { message: failed.error.message }), tone: 'error', busy: false };
  if (status.lastSyncedAt === null) return { text: t('settings.account.storage.status.synced'), tone: 'muted', busy: false };
  const time = new Date(status.lastSyncedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return { text: t('settings.account.storage.status.syncedAt', { time }), tone: 'muted', busy: false };
};

export const enrolmentWaitingText = (t: T, enrolment: Pick<NonNullable<AccountKeys['enrolment']>, 'match' | 'matchConfirmed'>): string => {
  if (!enrolment.match) return t('settings.account.storage.code.waiting');
  return enrolment.matchConfirmed ? t('settings.account.storage.code.matchConfirmedWaiting') : t('settings.account.storage.code.matchWaitingHere');
};
