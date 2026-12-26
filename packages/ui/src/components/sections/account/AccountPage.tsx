import React from 'react';

import { AccountStorageSection } from '@/components/sections/account/storage/AccountStorageSection';
import { DeviceFlowCode } from '@/components/sections/openchamber/DeviceFlowCode';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsBadge, SettingsSection, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import type { AccountSummary, SignInState } from '@/lib/account/status';
import { accountDevicesUrl } from '@/lib/account/accountDevicesUrl';
import { isCapacitorApp } from '@/lib/platform';
import { useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import { useAccountAvatar, useAccountRefreshOnOpen } from '@/hooks/useAccountOnOpen';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { useUIStore } from '@/stores/useUIStore';
import { PhoneNotificationsRow } from './PhoneNotificationsRow';
import { accountFailureMessage } from './accountFailure';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';

type T = ReturnType<typeof useI18n>['t'];

const displayName = (account: AccountSummary) =>
  [account.firstName, account.lastName].filter(Boolean).join(' ').trim() || account.email;

const AccountAvatar: React.FC<{ account: AccountSummary }> = ({ account }) => {
  const { t } = useI18n();
  const src = useAccountAvatar(account);

  return src ? (
    <img
      src={src}
      alt={t('settings.account.avatarAlt', { name: displayName(account) })}
      className="size-9 shrink-0 oc-tile-inset rounded-full object-cover"
      referrerPolicy="no-referrer"
    />
  ) : (
    <div className="flex size-9 shrink-0 items-center justify-center oc-tile-inset rounded-full">
      <Icon name="user-3" className="size-4 text-muted-foreground" />
    </div>
  );
};

const AccountRow: React.FC<{ account: AccountSummary; busy: boolean; signingOut: boolean; showOwner: boolean; onSignOut: () => void }> = ({ account, busy, signingOut, showOwner, onSignOut }) => {
  const { t } = useI18n();
  const name = displayName(account);
  return (
    <div className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 @xl:flex-row @xl:items-center @xl:gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <AccountAvatar account={account} />
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate typography-ui-label text-foreground">{name}</span>
            {showOwner ? <span className="shrink-0 oc-tile-inset rounded-full px-1.5 typography-micro text-muted-foreground">{t('settings.account.ownerBadge')}</span> : null}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 typography-meta text-muted-foreground">
            {name !== account.email ? <span className="truncate">{account.email}</span> : null}
            {account.managedBy ? <>
              {name !== account.email ? <span aria-hidden="true">·</span> : null}
              <span className="truncate">{t('settings.account.managedBy', { org: account.managedBy })}</span>
            </> : null}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 ps-10 @xl:ms-auto @xl:ps-0">
        <Button size="sm" variant="ghost" onClick={() => void openExternalUrl(`${account.siteUrl}/account/`)}>
          {t('settings.account.actions.manage')}
          <Icon name="external-link" className="size-3.5" />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void openExternalUrl(accountDevicesUrl(account.siteUrl))}>
          {t('settings.account.machines.manageDevices')}
          <Icon name="external-link" className="size-3.5" />
        </Button>
        <Button size="sm" variant="outline" disabled={busy} aria-busy={signingOut} onClick={onSignOut}>
          <ButtonFeedback state={signingOut ? 'pending' : null}>{t('settings.account.actions.signOut')}</ButtonFeedback>
        </Button>
      </div>
    </div>
  );
};

const signInEndedMessage = (t: T, signIn: SignInState) => {
  switch (signIn.state) {
    case 'denied':
      return t('settings.account.signIn.denied');
    case 'expired':
      return t('settings.account.signIn.expired');
    case 'failed':
      return t('settings.account.signIn.failed');
    case 'waiting':
      return null;
  }
};

export const AccountPage: React.FC = () => {
  const { t } = useI18n();
  const status = useOpenChamberAccountStore((state) => state.status);
  const loadFailed = useOpenChamberAccountStore((state) => state.loadFailed);
  const [busy, setBusy] = React.useState<'sign-in' | 'cancel' | string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  useAccountRefreshOnOpen();

  const signIn = status?.available ? status.signIn : null;

  const startSignIn = async () => {
    setBusy('sign-in');
    const result = await accountActions.startSignIn();
    setBusy(null);
    if (!result.ok) {
      toast.error(accountFailureMessage(t, result.reason));
      return;
    }
    void openExternalUrl(result.value.verificationUriComplete ?? result.value.verificationUri);
  };

  const cancelSignIn = async () => {
    setBusy('cancel');
    await accountActions.cancelSignIn();
    setBusy(null);
  };

  const signOut = async (account: AccountSummary) => {
    const confirmed = await confirm({
      title: t('settings.account.signOutConfirm.title', { email: account.email }),
      message: isCapacitorApp() ? t('settings.account.signOutConfirm.phone') : t('settings.account.signOutConfirm.server'),
      action: t('settings.account.signOutConfirm.action'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(account.id);
    const result = await accountActions.signOut(account.id);
    setBusy(null);
    if (!result.ok) {
      toast.error(accountFailureMessage(t, result.reason));
      return;
    }
    toast.success(result.value.revoked
      ? t('settings.account.toast.signedOut', { email: account.email })
      : t('settings.account.toast.signedOutOffline', { email: account.email }));
  };

  if (!status) {
    return (
      <SettingsPageLayout title={t('settings.page.account.title')} namedBySidebar>
        {loadFailed ? <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.loadFailed')}</p> : null}
      </SettingsPageLayout>
    );
  }

  if (!status.available) {
    return (
      <SettingsPageLayout title={t('settings.page.account.title')} namedBySidebar>
        <p className={SETTINGS_HELPER_CLASS}>
          {status.reason === 'enterprise_mode' ? t('settings.account.enterprise') : t('settings.account.notLaunched')}
        </p>
      </SettingsPageLayout>
    );
  }

  const { accounts, reachable } = status;
  const waiting = signIn?.state === 'waiting' ? signIn : null;
  const ended = signIn && !waiting ? signInEndedMessage(t, signIn) : null;
  const machine = status.machine;
  const owner = accounts.find((account) => account.owner) ?? null;
  const relayConflict = machine?.relay === 'conflict' ? t('settings.account.machine.relayConflict') : null;
  const statusLine = ended ?? (!reachable ? t('settings.account.unreachable') : relayConflict);

  return (
    <SettingsPageLayout title={t('settings.page.account.title')} namedBySidebar>
      <SettingsSection
        title={t('settings.account.section.account')}
        titleAccessory={status.production ? null : <SettingsBadge>{t('settings.account.testServer', { host: status.apiHost })}</SettingsBadge>}
        info={isCapacitorApp() ? t('settings.account.info.phone') : t('settings.account.info.server')}
        settingsItem="account.signin"
      >
        <div className="space-y-3">
          {accounts.length > 0 ? (
            <div className="divide-y divide-[var(--surface-subtle)]">
              {accounts.map((account) => (
                <AccountRow key={account.id} account={account} busy={busy !== null} signingOut={busy === account.id} showOwner={accounts.length > 1 && account.owner} onSignOut={() => void signOut(account)} />
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="typography-ui-label text-foreground">{t('settings.account.signedOut')}</p>
              {waiting ? null : (
                <Button size="sm" onClick={() => void startSignIn()} disabled={busy !== null} aria-busy={busy === 'sign-in'}>
                  <ButtonFeedback state={busy === 'sign-in' ? 'pending' : null}>{t('settings.account.actions.signIn')}</ButtonFeedback>
                </Button>
              )}
            </div>
          )}

          {waiting ? (
            <DeviceFlowCode
              title={t('settings.account.flow.title')}
              code={waiting.userCode}
              description={t('settings.account.flow.description', { host: new URL(waiting.verificationUri).host })}
              openLabel={t('settings.account.actions.openBrowser')}
              onOpen={() => void openExternalUrl(waiting.verificationUriComplete ?? waiting.verificationUri)}
              onCancel={() => void cancelSignIn()}
              disabled={busy === 'cancel'}
            />
          ) : null}

          {accounts.length > 0 && !waiting && isCapacitorApp() ? <PhoneNotificationsRow /> : null}

          {owner && !isCapacitorApp() ? (
            <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.machine.owner', { name: displayName(owner) })}</p>
          ) : null}

          <p className={cn('min-h-4 typography-meta', ended ? 'text-muted-foreground' : 'text-[var(--status-warning)]')}>
            {statusLine}
          </p>

          {accounts.length > 0 && !waiting ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => void startSignIn()} disabled={busy !== null} aria-busy={busy === 'sign-in'}>
                <ButtonFeedback state={busy === 'sign-in' ? 'pending' : null}>
                  <Icon name="add" className="size-4" />
                    {t('settings.account.actions.addAccount')}
                </ButtonFeedback>
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void openExternalUrl(`${accounts[0].siteUrl}/account/delete/`)}>
                {t('settings.account.actions.deleteAccount')}
                <Icon name="external-link" className="size-3.5" />
              </Button>
            </div>
          ) : null}
        </div>
      </SettingsSection>

      {accounts.length > 0 && (
        <p className={SETTINGS_HELPER_CLASS}>
          <SettingsInlineLink onClick={() => useUIStore.getState().setSettingsPage('remote-instances')}>
            {t('settings.account.machines.settingsLink')}
          </SettingsInlineLink>
        </p>
      )}

      {accounts.length > 0 ? <AccountStorageSection accounts={accounts} /> : null}
      {confirmDialog}
    </SettingsPageLayout>
  );
};
