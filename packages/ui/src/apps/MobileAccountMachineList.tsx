import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { accountFailureMessage } from '@/components/sections/account/accountFailure';
import { machineConnectProblemText } from '@/components/sections/account/machineConnectProblem';
import { AccountPage } from '@/components/sections/account/AccountPage';
import { PhoneDeviceRequests } from '@/components/sections/account/storage/PhoneDeviceRequests';
import { DeviceFlowCode } from '@/components/sections/openchamber/DeviceFlowCode';
import { MobileSheetRow, MobileSheetSection } from '@/components/ui/MobileSheetList';
import { useAccountMachineConnect, type MachineConnectState } from '@/hooks/useAccountMachineConnect';
import { useAccountMachines } from '@/hooks/useAccountMachines';
import { useAccountStatusOnMount } from '@/hooks/useAccountOnOpen';
import { useWelcomeAccountLinks } from '@/hooks/useWelcomeAccountLinks';
import type { MachineConnector } from '@/lib/account/machineConnectFlow';
import { isConnectable, type AccountMachine } from '@/lib/account/machines';
import type { AccountSummary } from '@/lib/account/status';
import { MobileFullscreenSurface } from './MobileFullscreenSurface';
import { useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

type T = ReturnType<typeof useI18n>['t'];

const machineHint = (t: T, machine: AccountMachine, own: MachineConnectState) => {
  switch (own?.phase) {
    case 'connecting': return t('settings.account.machines.connecting');
    case 'approval': return t('settings.account.machines.approvalNeeded');
    case 'failed': return machineConnectProblemText(t, own.problem, machine.name);
    default:
      if (machine.routeCheck === 'refused') return t('settings.account.machines.routeRefused', { machine: machine.name });
      return machine.online ? t('settings.account.machines.online') : t('mobile.connect.account.offline');
  }
};

const AccountMachineRows: React.FC<{
  account: AccountSummary;
  savedIds: ReadonlySet<string>;
  connector: MachineConnector;
  disabled: boolean;
  showEmail: boolean;
  onOpenAccount: (() => void) | null;
}> = ({ account, savedIds, connector, disabled, showEmail, onOpenAccount }) => {
  const { t } = useI18n();
  const { state, reload } = useAccountMachines(account.id);
  const { connectState, connect } = useAccountMachineConnect(account.id, connector, reload);
  if (state.status === 'loading') return null;
  const accountRow = (hint: string) => (
    <MobileSheetSection title={showEmail ? t('settings.account.section.machinesOf', { email: account.email }) : t('mobile.connect.account.title')}>
      <MobileSheetRow icon="user" onClick={onOpenAccount ?? undefined}>
        <span className="block py-1.5">
          <span dir="auto" className="oc-ui-start-align block truncate">{account.email}</span>
          <span className="block whitespace-normal typography-micro font-normal text-muted-foreground">{hint}</span>
        </span>
      </MobileSheetRow>
    </MobileSheetSection>
  );
  if (state.status === 'failed') return onOpenAccount ? accountRow(t('settings.account.machines.loadFailed')) : null;
  const machines = state.machines.filter((machine) => (isConnectable(machine) || machine.routeCheck === 'refused') && !machine.current && !savedIds.has(machine.instanceId ?? '') && !savedIds.has(machine.serverId ?? ''));
  if (machines.length === 0) {
    if (!onOpenAccount || state.machines.some((machine) => !machine.current && (isConnectable(machine) || machine.routeCheck === 'refused'))) return null;
    return accountRow(t('mobile.connect.account.noMachines'));
  }
  return (
    <MobileSheetSection title={showEmail ? t('settings.account.section.machinesOf', { email: account.email }) : t('mobile.connect.account.title')}>
      {machines.map((machine) => {
        const own = connectState?.machineId === machine.id ? connectState : null;
        return (
          <MobileSheetRow
            key={machine.id}
            icon={machine.surface === 'desktop' ? 'macbook' : 'server'}
            disabled={disabled || connectState?.phase === 'connecting'}
            meta={own?.phase === 'connecting' ? <Icon name="loader-4" className="size-4 animate-spin" /> : undefined}
            onClick={isConnectable(machine) ? () => connect(machine) : undefined}
          >
            <span className="block py-1.5">
              <span dir="auto" className="oc-ui-start-align block truncate">{machine.name}</span>
              <span className={own?.phase === 'failed' || (!own && machine.routeCheck === 'refused') ? 'block whitespace-normal typography-micro font-normal text-[var(--status-warning)]' : 'block truncate typography-micro font-normal text-muted-foreground'}>{machineHint(t, machine, own)}</span>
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
          <span className={failure ? 'block whitespace-normal typography-micro font-normal text-[var(--status-warning)]' : 'block truncate typography-micro font-normal text-muted-foreground'}>{failure ?? t('mobile.connect.account.signInHint')}</span>
        </span>
      </MobileSheetRow>
    </MobileSheetSection>
  );
};

export const MobileAccountMachines: React.FC<{
  savedIds: ReadonlySet<string>;
  connector: MachineConnector;
  disabled: boolean;
  welcome: boolean;
}> = ({ savedIds, connector, disabled, welcome }) => {
  const { t } = useI18n();
  useAccountStatusOnMount();
  const sectionRef = React.useRef<HTMLDivElement | null>(null);
  useWelcomeAccountLinks(welcome, sectionRef);
  const status = useOpenChamberAccountStore((state) => state.status);
  const accounts = status?.available ? status.accounts : [];
  const [accountOpen, setAccountOpen] = React.useState(false);
  const openAccount = React.useCallback(() => setAccountOpen(true), []);
  return (
    <div ref={sectionRef}>
      {accountOpen ? (
        <MobileFullscreenSurface open onClose={() => setAccountOpen(false)} ariaLabel={t('settings.page.account.title')} title={t('settings.page.account.title')}>
          <AccountPage />
        </MobileFullscreenSurface>
      ) : null}
      {status?.available && accounts.length === 0 ? <MobileAccountSignIn /> : null}
      {welcome && accounts.length > 0 ? <div className="px-2 pb-2 empty:hidden"><PhoneDeviceRequests /></div> : null}
      {accounts.map((account) => (
        <AccountMachineRows
          key={account.id}
          account={account}
          savedIds={savedIds}
          connector={connector}
          disabled={disabled}
          showEmail={accounts.length > 1}
          onOpenAccount={welcome ? openAccount : null}
        />
      ))}
    </div>
  );
};
