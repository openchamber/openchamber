import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { machineGlyphs } from '@/lib/locations/machine-icons';
import { accountFailureMessage } from '@/components/sections/account/accountFailure';
import { machineConnectProblemText } from '@/components/sections/account/machineConnectProblem';
import { AccountPage } from '@/components/sections/account/AccountPage';
import { PhoneDeviceRequests } from '@/components/sections/account/storage/PhoneDeviceRequests';
import { DeviceFlowCode } from '@/components/sections/openchamber/DeviceFlowCode';
import { MobileSheetRow, MobileSheetSection } from '@/components/ui/MobileSheetList';
import { useAccountMachineConnect, type MachineConnectState } from '@/hooks/useAccountMachineConnect';
import { useAccountMachineLists } from '@/hooks/useAccountMachines';
import { useAccountStatusOnMount } from '@/hooks/useAccountOnOpen';
import { machineActivity, useMachineList } from '@/hooks/useMachineList';
import { MachineStateLine } from '@/components/machine-work/MachineStateLine';
import { useWelcomeAccountLinks } from '@/hooks/useWelcomeAccountLinks';
import type { MachineConnector } from '@/lib/account/machineConnectFlow';
import type { AccountSummary } from '@/lib/account/status';
import { MobileFullscreenSurface } from './MobileFullscreenSurface';
import { useI18n } from '@/lib/i18n';
import { openExternalUrl } from '@/lib/url';
import { accountActions, useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import { isListedAccountMachine, phoneMachineRows, type PhoneConnectTarget, type PhoneMachineRow } from './mobileHubMachine';

type T = ReturnType<typeof useI18n>['t'];

const NO_ACCOUNTS: AccountSummary[] = [];

const rowHint = (t: T, row: PhoneMachineRow, own: MachineConnectState) => {
  if (row.connect?.via === 'hub') return t('mobile.instances.hub.connect');
  const machine = row.account?.machine;
  if (!machine) return '';
  switch (own?.phase) {
    case 'connecting': return t('settings.account.machines.connecting');
    case 'approval': return t('settings.account.machines.approvalNeeded');
    case 'failed': return machineConnectProblemText(t, own.problem, machine.name);
    default:
      if (machine.routeCheck === 'refused') return t('settings.account.machines.routeRefused', { machine: machine.name });
      return machine.online ? t('settings.account.machines.online') : t('mobile.connect.account.offline');
  }
};

const RowProgress: React.FC<{ active: boolean }> = ({ active }) => (
  <span className="flex size-4">{active ? <Icon name="loader-4" className="size-4 animate-spin" /> : null}</span>
);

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
      <MobileSheetRow icon="user" disabled={busy} aria-busy={busy} meta={<RowProgress active={busy} />} onClick={() => void start()}>
        <span className="block py-1.5">
          <span className="block truncate">{t('mobile.connect.account.signIn')}</span>
          <span className={failure ? 'block whitespace-normal typography-micro font-normal text-[var(--status-warning)]' : 'block truncate typography-micro font-normal text-muted-foreground'}>{failure ?? t('mobile.connect.account.signInHint')}</span>
        </span>
      </MobileSheetRow>
    </MobileSheetSection>
  );
};

export const MobileMachines: React.FC<{
  savedIds: ReadonlySet<string>;
  connector: MachineConnector;
  disabled: boolean;
  welcome: boolean;
  hub: ((target: PhoneConnectTarget) => void) | null;
}> = ({ savedIds, connector, disabled, welcome, hub }) => {
  const { t } = useI18n();
  useAccountStatusOnMount();
  const sectionRef = React.useRef<HTMLDivElement | null>(null);
  useWelcomeAccountLinks(welcome, sectionRef);
  const status = useOpenChamberAccountStore((state) => state.status);
  const accounts = status?.available ? status.accounts : NO_ACCOUNTS;
  const accountIds = React.useMemo(() => accounts.map((account) => account.id), [accounts]);
  const { lists, reload } = useAccountMachineLists(accountIds);
  const { connectState, connect } = useAccountMachineConnect(connector, reload);
  const { machines: hubMachines } = useMachineList(hub !== null);
  const [accountOpen, setAccountOpen] = React.useState(false);

  const loaded = lists.flatMap(({ accountId, state }) => (state.status === 'ready' ? [{ accountId, machines: state.machines }] : []));
  const rows = phoneMachineRows(loaded, hubMachines ?? [], savedIds, connectState?.phase === 'failed' ? connectState.machineId : null);
  const settled = lists.every(({ state }) => state.status !== 'loading');
  const anyListed = loaded.some(({ machines }) => machines.some(isListedAccountMachine));
  const accountRows = welcome && settled
    ? lists.filter(({ state }) => state.status === 'failed' || (rows.length === 0 && !anyListed))
    : [];

  const openRow = (row: PhoneMachineRow) => {
    if (row.connect?.via === 'account') connect(row.connect.entry.accountId, row.connect.entry.machine);
    else if (row.connect?.via === 'hub') hub?.(row.connect.target);
  };

  return (
    <div ref={sectionRef}>
      {accountOpen ? (
        <MobileFullscreenSurface open onClose={() => setAccountOpen(false)} ariaLabel={t('settings.page.account.title')} title={t('settings.page.account.title')}>
          <AccountPage />
        </MobileFullscreenSurface>
      ) : null}
      {status?.available && accounts.length === 0 ? <MobileAccountSignIn /> : null}
      {welcome && accounts.length > 0 ? <div className="px-2 pb-2 empty:hidden"><PhoneDeviceRequests /></div> : null}
      {rows.length > 0 || accountRows.length > 0 ? (
        <MobileSheetSection title={t('mobile.instances.machines.title')}>
          {rows.map((row) => {
            const machineId = row.account?.machine.id;
            const own = machineId !== undefined && connectState?.machineId === machineId ? connectState : null;
            const warning = row.connect?.via !== 'hub' && (own?.phase === 'failed' || (!own && row.account?.machine.routeCheck === 'refused'));
            const icon = hubMachines?.find(machine => machine.serverId === row.key)?.icon;
            return (
              <MobileSheetRow
                key={row.key}
                icon={machineGlyphs[icon ?? 'server']}
                disabled={disabled || connectState?.phase === 'connecting'}
                aria-busy={own?.phase === 'connecting'}
                meta={<RowProgress active={own?.phase === 'connecting'} />}
                onClick={row.connect ? () => openRow(row) : undefined}
              >
                <span className="block py-1.5">
                  <span dir="auto" className="oc-ui-start-align block truncate">{row.name}</span>
                  <MachineStateLine activity={machineActivity(hubMachines?.find(machine => machine.serverId === row.key))} />
                  <span className={warning ? 'block whitespace-normal typography-micro font-normal text-[var(--status-warning)]' : 'block truncate typography-micro font-normal text-muted-foreground'}>{rowHint(t, row, own)}</span>
                </span>
              </MobileSheetRow>
            );
          })}
          {accountRows.map(({ accountId, state }) => {
            const account = accounts.find((entry) => entry.id === accountId);
            if (!account) return null;
            return (
              <MobileSheetRow key={`account:${accountId}`} icon="user" onClick={() => setAccountOpen(true)}>
                <span className="block py-1.5">
                  <span dir="auto" className="oc-ui-start-align block truncate">{account.email}</span>
                  <span className="block whitespace-normal typography-micro font-normal text-muted-foreground">
                    {state.status === 'failed' ? t('settings.account.machines.loadFailed') : t('mobile.connect.account.noMachines')}
                  </span>
                </span>
              </MobileSheetRow>
            );
          })}
        </MobileSheetSection>
      ) : null}
    </div>
  );
};
