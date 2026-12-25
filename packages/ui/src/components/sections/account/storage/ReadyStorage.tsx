import React from 'react';

import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { SettingsControlGroup, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { BusyButton } from '@/components/sections/BusyButton';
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
import { syncStatusLine } from './storageStatusText';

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
  const namespaces = sync?.status?.namespaces ?? {};
  const needsChoice = Object.values(namespaces).some((namespace) => namespace.state === 'needs-choice');
  const status = syncStatusLine(t, locale, sync, needsChoice);

  return (
    <div className="space-y-5">
      {withSync ? <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn('flex min-w-0 items-center gap-1.5 typography-ui-label', status.tone === 'error' ? 'text-[var(--status-error)]' : status.tone === 'warning' ? 'text-[var(--status-warning)]' : 'text-foreground')}>
          {keys.keys === 'rotating' || status.busy ? <Spinner className="size-3.5" /> : null}
          <span className="truncate" title={status.text}>{keys.keys === 'rotating' ? t('settings.account.storage.rotating') : status.text}</span>
        </p>
        <BusyButton size="sm" variant="ghost" busy={busy} disabled={!sync?.configured} onClick={onSyncNow}>{t('settings.account.storage.syncNow')}</BusyButton>
      </div> : <p className="typography-ui-label text-foreground">{t('settings.account.storage.phone.role')}</p>}

      {withSync && needsChoice ? (
        <div className="space-y-2 rounded-lg bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)] p-3">
          <p className="typography-ui-label text-foreground">{t('settings.account.storage.firstSync.title')}</p>
          <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.firstSync.description')}</p>
          <div className="flex flex-wrap gap-2">
            <BusyButton size="sm" busy={busy} onClick={() => onFirstSync('account')}>{t('settings.account.storage.firstSync.account')}</BusyButton>
            <BusyButton size="sm" variant="outline" busy={busy} onClick={() => onFirstSync('local')}>{t('settings.account.storage.firstSync.local')}</BusyButton>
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

      {keys.safetyCode ? <SafetyCodeSection code={keys.safetyCode} accountId={keys.accountId} root={keys.safetyRoot ?? null} /> : null}

      <InvitePanel invitation={keys.invitation ?? null} busy={busy} onOpen={onOpenInvitation} onClose={onCloseInvitation} />

      {withSync ? <div className="flex items-center gap-1.5">
        <BusyButton size="sm" variant="ghost" busy={busy} disabled={keys.keys !== 'ready'} onClick={onNewKit}>{t('settings.account.storage.newKit')}</BusyButton>
        <SettingsInfoHint>{t('settings.account.storage.newKit.info')}</SettingsInfoHint>
      </div> : null}
    </div>
  );
};
