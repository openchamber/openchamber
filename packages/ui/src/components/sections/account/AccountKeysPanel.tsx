import React from 'react';

import { SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { BusyButton } from '@/components/sections/BusyButton';
import { BusyDots } from '@/components/ui/busy-dots';
import { useAccountKeysReady } from '@/hooks/useAccountKeysReady';
import { useAccountStorage, useAccountStorageDraft } from '@/hooks/useAccountStorage';
import { failureText, useEnrolmentFlows } from '@/hooks/useEnrolmentFlows';
import { cancelAccountKeysPrompt, type AccountKeysPrompt } from '@/lib/account/accountKeysPrompt';
import type { StorageRequestError } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import { EnrolmentCodePanel, JoinStorage } from './storage/JoinStorage';
import { problemText } from './storage/keysProblem';
import { RecoveryKitPanel } from './storage/RecoveryKitPanel';

export const AccountKeysPanel: React.FC<{ prompt: AccountKeysPrompt }> = ({ prompt }) => {
  const { t } = useI18n();
  const { accountId } = prompt;
  const storage = useAccountStorage(true);
  const keys = storage.keys?.find((entry) => entry.accountId === accountId) ?? null;
  const email = useOpenChamberAccountStore((state) => (state.status?.available ? state.status.accounts.find((account) => account.id === accountId)?.email ?? '' : ''));
  const [kit, setKit] = useAccountStorageDraft(storage.backend, keys);
  const [kitError, setKitError] = React.useState<string | null>(null);
  const { busy, run, canScan, scanToJoin } = useEnrolmentFlows(storage, keys);
  const ready = keys?.keys === 'ready' || keys?.keys === 'rotating';
  useAccountKeysReady(ready, React.useCallback(() => prompt.finish(true), [prompt]));

  const backend = storage.backend;
  if (!keys || !backend || ready) {
    return <p className={SETTINGS_HELPER_CLASS}>{storage.loadFailed ? t('settings.account.storage.offline') : <>{t('settings.account.storage.checking')}<BusyDots /></>}</p>;
  }

  if (keys.draft && kit) {
    return (
      <RecoveryKitPanel
        kit={kit}
        kind={keys.draft}
        email={email}
        busy={busy}
        error={kitError}
        onConfirm={async (check) => {
          await run(async () => {
            setKitError(null);
            storage.apply((await backend.confirmDraft(accountId, check)).accounts);
            setKit(null);
          }, (error: StorageRequestError | null) => setKitError(failureText(t, error)));
        }}
        onCancel={cancelAccountKeysPrompt}
      />
    );
  }

  switch (keys.keys) {
    case 'checking':
      return <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.checking')}<BusyDots /></p>;
    case 'offline':
      return <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.offline')}</p>;
    case 'needs-setup':
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="typography-ui-label text-foreground">{t('settings.account.storage.setup.description')}</p>
          <BusyButton size="sm" busy={busy} onClick={() => void run(async () => { setKit((await backend.beginSetup(accountId)).kit); await storage.reload(); })}>
            {t('settings.account.storage.setup.action')}
          </BusyButton>
        </div>
      );
    case 'needs-enrolment':
      return (
        <JoinStorage
          keys={keys}
          busy={busy}
          canScan={canScan}
          onScan={() => scanToJoin(accountId)}
          onStartEnrolment={() => void run(async () => { await backend.startEnrolment(accountId); await storage.reload(); })}
          onRestore={async (text) => (await run(async () => storage.apply((await backend.restore(accountId, text)).accounts))) !== null}
        />
      );
    case 'waiting-approval':
      return keys.enrolment ? (
        <EnrolmentCodePanel
          enrolment={keys.enrolment}
          busy={busy}
          onMatchSeen={() => void run(async () => storage.apply((await backend.confirmMatchSeen(accountId)).accounts))}
          onCancel={() => void run(async () => storage.apply((await backend.cancelEnrolment(accountId)).accounts))}
        />
      ) : null;
    default:
      return <p className="typography-ui-label text-[var(--status-warning)]">{problemText(t, keys.keys)}</p>;
  }
};
