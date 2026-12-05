import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { accountFailureMessage } from '@/components/sections/account/accountFailure';
import { DeviceFlowCode } from '@/components/sections/openchamber/DeviceFlowCode';
import { MobileSheetRow, MobileSheetSection } from '@/components/ui/MobileSheetList';
import { useAccountMachineConnect, type MachineConnector } from '@/hooks/useAccountMachineConnect';
import { useAccountMachines } from '@/hooks/useAccountMachines';
import { useAccountStatusOnMount } from '@/hooks/useAccountOnOpen';
import { isConnectable } from '@/lib/account/machines';
import type { AccountSummary } from '@/lib/account/status';
import { useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

const AccountMachineRows: React.FC<{
  account: AccountSummary;
  savedIds: ReadonlySet<string>;
  connector: MachineConnector;
  disabled: boolean;
  showEmail: boolean;
}> = ({ account, savedIds, connector, disabled, showEmail }) => {
  const { t } = useI18n();
  const { state, reload } = useAccountMachines(account.id);
  const { connectState, connect } = useAccountMachineConnect(account.id, connector, reload);
  if (state.status !== 'ready') return null;
  const machines = state.machines.filter((machine) => isConnectable(machine) && !savedIds.has(machine.instanceId ?? '') && !savedIds.has(machine.serverId ?? ''));
  if (machines.length === 0) return null;
  return (
    <MobileSheetSection title={showEmail ? t('settings.account.section.machinesOf', { email: account.email }) : t('mobile.connect.account.title')}>
      {machines.map((machine) => {
        const own = connectState?.machineId === machine.id ? connectState.phase : null;
        const hint = own === 'connecting'
          ? t('settings.account.machines.connecting')
          : own === 'approval'
            ? t('settings.account.machines.approvalNeeded')
            : own === 'failed'
              ? t('settings.account.machines.connectFailed')
              : machine.online ? t('settings.account.machines.online') : t('mobile.connect.account.offline');
        return (
          <MobileSheetRow
            key={machine.id}
            icon={machine.surface === 'desktop' ? 'macbook' : 'server'}
            disabled={disabled || connectState?.phase === 'connecting'}
            meta={own === 'connecting' ? <Icon name="loader-4" className="size-4 animate-spin" /> : undefined}
            onClick={() => connect(machine)}
          >
            <span className="block py-1.5">
              <span dir="auto" className="oc-ui-start-align block truncate">{machine.name}</span>
              <span className="block truncate typography-micro font-normal text-muted-foreground">{hint}</span>
            </span>
          </MobileSheetRow>
        );
      })}
    </MobileSheetSection>
  );
};

const MobileAccountSignIn: React.FC = () => {
  const { t } = useI18n();
  const status = useOpenChamberAccountStore((state) => state.status);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const waiting = status?.available && status.signIn?.state === 'waiting' ? status.signIn : null;
  const start = async () => {
    setBusy(true);
    setFailure(null);
    const result = await accountActions.startSignIn();
    setBusy(false);
    if (!result.ok) {
      setFailure(accountFailureMessage(t, result.reason));
      return;
    }
    void openExternalUrl(result.value.verificationUriComplete ?? result.value.verificationUri);
  };
  if (waiting) {
    return (
      <div className="px-2 pt-2">
        <DeviceFlowCode
          title={t('settings.account.flow.title')}
          code={waiting.userCode}
          description={t('settings.account.flow.description', { host: new URL(waiting.verificationUri).host })}
          openLabel={t('settings.account.actions.openBrowser')}
          onOpen={() => void openExternalUrl(waiting.verificationUriComplete ?? waiting.verificationUri)}
          onCancel={() => void accountActions.cancelSignIn()}
          disabled={false}
        />
      </div>
    );
  }
  return (
    <MobileSheetSection title={t('mobile.connect.account.title')}>
      <MobileSheetRow icon="user" disabled={busy} onClick={() => void start()}>
        <span className="block py-1.5">
          <span className="block truncate">{t('mobile.connect.account.signIn')}</span>
          <span className={failure ? 'block typography-micro font-normal text-[var(--status-warning)]' : 'block truncate typography-micro font-normal text-muted-foreground'}>{failure ?? t('mobile.connect.account.signInHint')}</span>
        </span>
      </MobileSheetRow>
    </MobileSheetSection>
  );
};

export const MobileAccountMachines: React.FC<{
  savedIds: ReadonlySet<string>;
  connector: MachineConnector;
  disabled: boolean;
}> = ({ savedIds, connector, disabled }) => {
  useAccountStatusOnMount();
  const status = useOpenChamberAccountStore((state) => state.status);
  const accounts = status?.available ? status.accounts : [];
  if (status?.available && accounts.length === 0) return <MobileAccountSignIn />;
  return (
    <>
      {accounts.map((account) => (
        <AccountMachineRows
          key={account.id}
          account={account}
          savedIds={savedIds}
          connector={connector}
          disabled={disabled}
          showEmail={accounts.length > 1}
        />
      ))}
    </>
  );
};
