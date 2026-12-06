import React from 'react';

import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsControlGroup, SettingsGroupTitle, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { AccountKeys, SyncStatus } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { EnrolmentRequest, type EnrolmentRequestActions } from './EnrolmentRequest';
import { ExtensionRemovals } from './ExtensionRemovals';
import { InvitePanel } from './InvitePanel';
import { SafetyCodeSection } from './SafetyCodeSection';
import { SignInsHereToo } from './SignInsHereToo';
import { SyncKinds, type SyncKindActions } from './SyncKinds';

type T = ReturnType<typeof useI18n>['t'];

type StatusLine = { text: string; tone: 'muted' | 'error'; busy: boolean };

const statusLine = (t: T, locale: string, sync: SyncStatus | null): StatusLine => {
  const status = sync?.status;
  if (!status) return { text: t('settings.account.storage.status.notStarted'), tone: 'muted', busy: false };
  if (status.state === 'syncing') return { text: t('settings.account.storage.status.syncing'), tone: 'muted', busy: true };
  const failed = Object.values(status.namespaces).find((namespace) => namespace.state === 'error' && namespace.error);
  if (failed?.error) return { text: t('settings.account.storage.status.error', { message: failed.error.message }), tone: 'error', busy: false };
  if (status.lastSyncedAt === null) return { text: t('settings.account.storage.status.synced'), tone: 'muted', busy: false };
  const time = new Date(status.lastSyncedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return { text: t('settings.account.storage.status.syncedAt', { time }), tone: 'muted', busy: false };
};

export const ReadyStorage: React.FC<{
  keys: AccountKeys;
  sync: SyncStatus | null;
  busy: boolean;
  requestActions: EnrolmentRequestActions;
  onOpenInvitation: () => void;
  onCloseInvitation: () => void;
  kindActions: SyncKindActions;
  onFirstSync: (choice: 'account' | 'local') => void;
  onSyncNow: () => void;
  onNewKit: () => void;
  withSync: boolean;
}> = ({ keys, sync, busy, requestActions, onOpenInvitation, onCloseInvitation, kindActions, onFirstSync, onSyncNow, onNewKit, withSync }) => {
  const { t, locale } = useI18n();
  const status = statusLine(t, locale, sync);
  const namespaces = sync?.status?.namespaces ?? {};
  const needsChoice = Object.values(namespaces).some((namespace) => namespace.state === 'needs-choice');

  return (
    <div className="space-y-5">
      {withSync ? <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn('flex min-w-0 items-center gap-1.5 typography-ui-label', status.tone === 'error' ? 'text-[var(--status-error)]' : 'text-foreground')}>
          {keys.keys === 'rotating' || status.busy ? <Spinner className="size-3.5" /> : null}
          <span className="truncate" title={status.text}>{keys.keys === 'rotating' ? t('settings.account.storage.rotating') : status.text}</span>
        </p>
        <Button size="sm" variant="ghost" disabled={busy || !sync?.configured} onClick={onSyncNow}>{t('settings.account.storage.syncNow')}</Button>
      </div> : <p className="typography-ui-label text-foreground">{t('settings.account.storage.phone.role')}</p>}

      {withSync && needsChoice ? (
        <div className="space-y-2 rounded-md bg-[var(--status-info-background)] p-3">
          <p className="typography-ui-label text-foreground">{t('settings.account.storage.firstSync.title')}</p>
          <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.firstSync.description')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => onFirstSync('account')}>{t('settings.account.storage.firstSync.account')}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onFirstSync('local')}>{t('settings.account.storage.firstSync.local')}</Button>
          </div>
        </div>
      ) : null}

      {keys.pendingEnrolments.length > 0 ? (
        <SettingsControlGroup title={t('settings.account.storage.requests.title')}>
          <div className="space-y-2">
            {keys.pendingEnrolments.map((request) => (
              <EnrolmentRequest key={request.id} request={request} busy={busy} actions={requestActions} />
            ))}
          </div>
        </SettingsControlGroup>
      ) : null}

      {withSync && sync ? <SyncKinds sync={sync} busy={busy} actions={kindActions} /> : null}

      {withSync ? <SignInsHereToo /> : null}

      {withSync ? <ExtensionRemovals enabled={sync?.configured ?? false} /> : null}

      <div className="space-y-1">
        <SettingsGroupTitle>{t('settings.account.storage.devices.title')}</SettingsGroupTitle>
        <p className="typography-meta text-muted-foreground">
          {keys.devices.map((device, index) => (
            <React.Fragment key={device.id}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              <span className={device.current ? 'text-foreground' : undefined}>
                {device.name ?? device.id}{device.current ? ` (${t('settings.account.storage.devices.current')})` : ''}
              </span>
            </React.Fragment>
          ))}
        </p>
      </div>

      {keys.safetyCode ? <SafetyCodeSection code={keys.safetyCode} accountId={keys.accountId} root={keys.safetyRoot ?? null} /> : null}

      <InvitePanel invitation={keys.invitation ?? null} busy={busy} onOpen={onOpenInvitation} onClose={onCloseInvitation} />

      {withSync ? <div className="flex items-center gap-1.5">
        <Button size="sm" variant="ghost" disabled={busy || keys.keys !== 'ready'} onClick={onNewKit}>{t('settings.account.storage.newKit')}</Button>
        <SettingsInfoHint>{t('settings.account.storage.newKit.info')}</SettingsInfoHint>
      </div> : null}
    </div>
  );
};
