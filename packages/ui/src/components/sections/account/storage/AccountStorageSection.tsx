import React from 'react';

import { SettingsSection, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { BusyDots } from '@/components/ui/busy-dots';
import { toast } from '@/components/ui';
import type { AccountSummary } from '@/lib/account/status';
import { StorageRequestError, type AccountKeys } from '@/lib/account/storage';
import { useI18n } from '@/lib/i18n';
import { accountActions } from '@/stores/useOpenChamberAccountStore';
import { useAccountStorage, useAccountStorageDraft } from '@/hooks/useAccountStorage';
import { failureText, useEnrolmentFlows } from '@/hooks/useEnrolmentFlows';
import { kindLabel } from '@/lib/account/syncKinds';
import { usePendingAccountLink } from '@/hooks/usePendingAccountLink';

import { AccountExportSection } from './AccountExportSection';
import { EnrolmentCodePanel, JoinStorage } from './JoinStorage';
import { LinkPrompt } from './LinkPrompt';
import { PlanConflictDialog } from './PlanConflictDialog';
import { ReadyStorage } from './ReadyStorage';
import { RecoveryKitPanel } from './RecoveryKitPanel';

type T = ReturnType<typeof useI18n>['t'];

const problemText = (t: T, state: AccountKeys['keys']): string | null => {
  switch (state) {
    case 'keys-unreadable': return t('settings.account.storage.problem.keysUnreadable');
    case 'revoked': return t('settings.account.storage.problem.revoked');
    case 'fork-detected': return t('settings.account.storage.problem.fork');
    case 'incarnation-changed': return t('settings.account.storage.problem.reset');
    case 'unsupported-format': return t('settings.account.storage.problem.update');
    default: return null;
  }
};

export const AccountStorageSection: React.FC<{ accounts: AccountSummary[] }> = ({ accounts }) => {
  const { t } = useI18n();
  const storage = useAccountStorage(accounts.length > 0);
  const [kitError, setKitError] = React.useState<string | null>(null);
  const keys = storage.keys?.find((entry) => entry.syncs) ?? null;
  const syncAccount = accounts.find((account) => account.id === keys?.accountId) ?? accounts[0] ?? null;
  const [kit, setKit] = useAccountStorageDraft(storage.backend, keys);
  const [conflict, setConflict] = React.useState<{ key: string; title: string } | null>(null);
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirmDialog();

  const { busy, run, canScan, scanToJoin, followLink, requestActions } = useEnrolmentFlows(storage, keys);

  const pendingLink = usePendingAccountLink(keys);

  const retire = async (namespace: string, retired: boolean) => {
    const target = storage.backend;
    if (!target) return;
    if (retired) {
      const kind = kindLabel(t, namespace);
      const confirmed = await askConfirm({
        title: t('settings.account.storage.kind.remove.title', { kind }),
        message: t('settings.account.storage.kind.remove.message', { kind }),
        action: t('settings.account.storage.kind.remove.action'),
        destructive: true,
      });
      if (!confirmed) return;
    }
    await run(async () => { await target.setRetired(namespace, retired); await storage.reload(); });
  };

  const backend = storage.backend;
  if (!keys || !syncAccount || !backend) {
    return (
      <SettingsSection title={t('settings.account.section.sync')} info={t('settings.account.storage.info')}>
        <p className={SETTINGS_HELPER_CLASS}>{storage.loadFailed ? t('settings.account.storage.offline') : <>{t('settings.account.storage.checking')}<BusyDots /></>}</p>
      </SettingsSection>
    );
  }

  const accountId = keys.accountId;
  const problem = problemText(t, keys.keys);
  const others = accounts.filter((account) => account.id !== accountId);

  const begin = (kind: 'setup' | 'new-kit') => run(async () => {
    setKitError(null);
    const answer = kind === 'setup' ? await backend.beginSetup(accountId) : await backend.beginNewKit(accountId);
    setKit(answer.kit);
    await storage.reload();
  });

  const confirm = (check: string) => run(async () => {
    setKitError(null);
    storage.apply((await backend.confirmDraft(accountId, check)).accounts);
    setKit(null);
  }, (error: StorageRequestError | null) => setKitError(failureText(t, error)));

  const body = (() => {
    if (keys.draft && kit) {
      return (
        <RecoveryKitPanel
          kit={kit}
          kind={keys.draft}
          email={syncAccount.email}
          busy={busy}
          error={kitError}
          onConfirm={(check) => void confirm(check)}
          onCancel={() => void run(async () => {
            storage.apply((await backend.discardDraft(accountId)).accounts);
            setKit(null);
          })}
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
            <Button size="sm" disabled={busy} onClick={() => void begin('setup')}>{t('settings.account.storage.setup.action')}</Button>
          </div>
        );
      case 'needs-enrolment':
        return (
          <JoinStorage
            keys={keys}
            busy={busy}
            canScan={canScan}
            onScan={() => void scanToJoin(accountId)}
            onStartEnrolment={() => void run(async () => { await backend.startEnrolment(accountId); await storage.reload(); })}
            onRestore={async (text) => {
              const restored = await run(async () => storage.apply((await backend.restore(accountId, text)).accounts));
              if (restored === null) return false;
              toast.success(t('settings.account.storage.toast.restored'));
              return true;
            }}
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
      case 'ready':
      case 'rotating':
        return (
          <ReadyStorage
            keys={keys}
            sync={storage.sync}
            busy={busy}
            requestActions={requestActions}
            onOpenInvitation={() => void run(async () => storage.apply((await backend.openInvitation(accountId)).accounts))}
            onCloseInvitation={() => void run(async () => storage.apply((await backend.closeInvitation(accountId)).accounts))}
            kindActions={{
              onToggle: (namespace, enabled) => void run(async () => { await backend.setKind(namespace, enabled); await storage.reload(); }),
              onConfirmDeletes: (namespace, token) => void run(async () => { await backend.confirmDeletes(namespace, token); await backend.syncNow(); await storage.reload(); }),
              onRetire: (namespace, retired) => void retire(namespace, retired),
              onResolve: (_namespace, key, title) => setConflict({ key, title }),
            }}
            onFirstSync={(choice) => void run(async () => { await backend.chooseFirstSync(choice); await storage.reload(); })}
            onSyncNow={() => void run(async () => { await backend.syncNow(); await storage.reload(); })}
            onNewKit={() => void begin('new-kit')}
            withSync={backend.kind === 'server'}
          />
        );
      default:
        return (
          <div className="space-y-2">
            <p className="typography-ui-label text-[var(--status-warning)]">{problem}</p>
            {keys.keys === 'incarnation-changed' ? (
              <Button size="sm" disabled={busy} onClick={() => void run(async () => storage.apply((await backend.rejoin(accountId)).accounts))}>
                {t('settings.account.storage.rejoin')}
              </Button>
            ) : null}
            {keys.keys === 'keys-unreadable' ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { await accountActions.signOut(accountId); })}>
                {t('settings.account.storage.signOut')}
              </Button>
            ) : null}
          </div>
        );
    }
  })();

  return (
    <>
      <SettingsSection title={t('settings.account.section.sync')} info={t('settings.account.storage.info')} settingsItem="account.sync">
        <div className="space-y-3">
          {pendingLink.link ? (
            <LinkPrompt
              link={pendingLink.link}
              keys={keys}
              busy={busy}
              onConfirm={(link) => { pendingLink.dismiss(); void followLink(keys.accountId, link); }}
              onDismiss={pendingLink.dismiss}
            />
          ) : null}
          {body}
          {others.length > 0 ? (
            <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.storage.otherAccount', { email: syncAccount.email })}</p>
          ) : null}
        </div>
      </SettingsSection>
      {backend.kind === 'server' && storage.sync?.policy.accountSync && (keys.keys === 'ready' || keys.keys === 'rotating') ? (
        <AccountExportSection backend={backend} secretsAllowed={storage.sync?.policy.accountSyncSecrets ?? false} />
      ) : null}
      {confirmDialog}
      <PlanConflictDialog backend={backend} target={conflict} onClose={() => { setConflict(null); void storage.reload(); }} />
    </>
  );
};
