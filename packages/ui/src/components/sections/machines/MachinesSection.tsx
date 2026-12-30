import React from 'react';
import { SettingsCheckboxRow, SettingsSection, SettingsStackedField, SETTINGS_NUMBER_INPUT_CLASS } from '@/components/sections/shared/SettingsSection';
import { SettingsInlineLink } from '@/components/sections/classification/JevAccessNote';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/number-input';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { useAgentSlots } from '@/hooks/useAgentSlots';
import { ThisMachineIconPicker } from './MachineIconPicker';
import { useAutoIncludesLocal } from '@/hooks/useAutoIncludesLocal';
import { useMachineAccess } from '@/hooks/useMachineAccess';
import { useMachineList } from '@/hooks/useMachineList';
import { useAccountMachineLists } from '@/hooks/useAccountMachines';
import { useAccountStorage } from '@/hooks/useAccountStorage';
import { useRefreshStaleWindows } from '@/hooks/useRefreshStaleWindows';
import type { DesktopHost } from '@/lib/desktopHosts';
import { MachineRequestError } from '@/lib/locations/nodes-api';
import { useI18n } from '@/lib/i18n';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import { useAccountMachineSource } from '@/hooks/useAccountMachineSource';
import { AccountKeysDialog } from '@/components/sections/account/AccountKeysDialog';
import type { MachineConnector } from '@/lib/account/machineConnectFlow';
import type { AccountSummary } from '@/lib/account/status';
import type { Machine } from '@/lib/locations/nodes-api';
import { AccountMachineRow } from './AccountMachineRow';
import { AddMachineDialog } from './AddMachineDialog';
import { MachineAccountDialog } from './MachineAccountDialog';
import { MachineRow, type MachineWindowControls } from './MachineRow';
import { ProjectsFolderField } from './ProjectsFolderField';
import { PreviewDomainField } from './PreviewDomainField';
import { machineRequestErrorText } from './machine-error';
import { joinMachineRows } from './machine-rows';
import { useAccountWindows } from './useAccountWindows';

export interface DesktopWindows {
  hosts: DesktopHost[];
  loading: boolean;
  otherServerName?: string | undefined;
  refresh: () => void;
  controlsFor: (host: DesktopHost) => MachineWindowControls;
  connectAccountMachine: MachineConnector;
}

const NO_ACCOUNTS: AccountSummary[] = [];

function AgentSlotsField() {
  const { t } = useI18n();
  const { slots, loadFailed, saving, save } = useAgentSlots();
  return (
    <SettingsStackedField label={t('settings.machines.slots.labelPlain')} info={t('settings.machines.slots.info')} settingsItem="machines.local-slots">
      <NumberInput
        value={slots}
        min={1}
        max={64}
        disabled={slots === undefined || saving}
        deferExternalValueWhileFocused
        aria-label={t('settings.machines.slots.labelPlain')}
        className={SETTINGS_NUMBER_INPUT_CLASS}
        onValueChange={(value) => void save(value)}
      />
      {loadFailed && <p role="status" className="typography-meta text-destructive">{t('settings.machines.slots.loadFailed')}</p>}
    </SettingsStackedField>
  );
}

function AutoIncludesLocalField() {
  const { t } = useI18n();
  const { included, loadFailed, saving, save } = useAutoIncludesLocal();
  const label = t('settings.machines.auto');
  return (
    <SettingsCheckboxRow
      checked={included ?? true}
      disabled={included === undefined || saving}
      loading={saving}
      onChange={(next) => void save(next)}
      label={label}
      ariaLabel={label}
      info={t('settings.machines.autoInfo')}
      settingsItem="machines.auto-local"
      footer={loadFailed ? <p role="status" className="typography-meta text-destructive">{t('settings.machines.autoLocal.loadFailed')}</p> : undefined}
    />
  );
}

export function MachineAccessField({ onChange }: { onChange: () => void }) {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.status === 'known' && state.remoteMachines);
  const accountsOn = useOpenChamberAccountStore((state) => state.status?.available === true) && remoteMachines;
  const { allowed, saving, save } = useMachineAccess(accountsOn);
  if (!accountsOn || allowed === undefined) return null;
  return (
    <SettingsCheckboxRow
      checked={allowed}
      disabled={saving}
      loading={saving}
      onChange={(next) => void save(next).then(onChange)}
      label={t('settings.machines.accountHubs.label')}
      ariaLabel={t('settings.machines.accountHubs.label')}
      info={t('settings.machines.accountHubs.description')}
      settingsItem="machines.account-hubs"
    />
  );
}

export function ThisComputerSection() {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.status === 'known' && state.remoteMachines);
  if (!remoteMachines) return null;
  return (
    <SettingsSection title={t('settings.machines.thisComputer')} titleAccessory={<ThisMachineIconPicker />} contentClassName="space-y-4">
      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-[auto_minmax(0,24rem)] @3xl:gap-10">
        <AgentSlotsField />
        <ProjectsFolderField />
        <PreviewDomainField />
      </div>
      <AutoIncludesLocalField />
    </SettingsSection>
  );
}

export function MachinesSection({ windows, onAdd, canAdd, onConnectPhone, webAdding, onWebAddingDone }: {
  windows?: DesktopWindows;
  onAdd: () => void;
  canAdd: boolean;
  onConnectPhone?: () => void;
  webAdding: boolean;
  onWebAddingDone: () => void;
}) {
  const { t } = useI18n();
  const [accountFor, setAccountFor] = React.useState<{ machine: Machine; autoStart: boolean } | null>(null);
  const accountsAvailable = useOpenChamberAccountStore((state) => state.status?.available === true);
  const accounts = useOpenChamberAccountStore((state) => (state.status?.available ? state.status.accounts : NO_ACCOUNTS));
  const hasAccount = accounts.length > 0;
  const accountIds = React.useMemo(() => accounts.map((account) => account.id), [accounts]);
  const { lists, reload } = useAccountMachineLists(accountIds);
  const accountWindowFor = useAccountWindows(lists, reload, windows?.connectAccountMachine ?? null);
  const { keys } = useAccountStorage(hasAccount);
  const { machines, error, applyChange } = useMachineList();
  const policyKnown = useEnterprisePolicyStore((state) => state.status === 'known');
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  const hubOff = error instanceof MachineRequestError && error.code === 'enterprise_mode';
  const accountMachines = useAccountMachineSource(hasAccount && !hubOff);
  const accountDevices = new Map<string, { siteUrl: string; hasKeys: boolean }>();
  const listedAccountComputers = new Map<string, { deviceId: string; name: string }>();
  for (const { accountId, state } of lists) {
    const account = accounts.find((entry) => entry.id === accountId);
    if (!account || state.status !== 'ready') continue;
    const keyHolders = new Set(keys?.find((entry) => entry.accountId === accountId)?.devices.map((device) => device.id));
    for (const device of state.machines) {
      if (!device.serverId) continue;
      const first = accountDevices.get(device.serverId);
      accountDevices.set(device.serverId, { siteUrl: first?.siteUrl ?? account.siteUrl, hasKeys: first?.hasKeys === true || keyHolders.has(device.id) });
      if (!device.current && (device.surface === 'desktop' || device.surface === 'server')) {
        listedAccountComputers.set(device.serverId, { deviceId: device.id, name: device.name });
      }
    }
  }
  const accountStatusKnown = accountsAvailable && lists.every(({ state }) => state.status === 'ready');
  const accountStatusLoading = accountsAvailable && lists.some(({ state }) => state.status === 'loading');
  const rows = joinMachineRows(hubOff ? [] : machines ?? [], windows?.hosts ?? [], windows?.otherServerName === undefined);
  const listedServerIds = new Set(rows.map((row) => row.serverId));
  const accountTargetVerified = accountFor !== null && machines?.find((machine) => machine.id === accountFor.machine.id)?.reach !== 'refused';
  const accountLinks = accountMachines.machines.filter((machine) => machine.serverId && machine.nodeId === null).map((machine) => ({
    machine,
    busy: accountMachines.connecting === machine.serverId,
    onConnect: () => { if (machine.serverId) void accountMachines.connect(machine.serverId); },
  }));
  const pendingAccountMachines = accountLinks.filter(({ machine }) => !listedServerIds.has(machine.serverId ?? undefined));
  const managedServerIds = new Set(accountMachines.machines.map((machine) => machine.serverId));
  const accountOnlyComputers = [...listedAccountComputers].filter(([serverId]) => !listedServerIds.has(serverId) && !managedServerIds.has(serverId));
  const failureText = error && !hubOff ? machineRequestErrorText(t, error, 'settings.machines.loadFailed') : null;
  const loading = (machines === null && !error) || windows?.loading === true;
  useRefreshStaleWindows(hubOff ? null : machines, windows?.hosts ?? [], windows?.refresh);
  if (!policyKnown) return null;
  if (!remoteMachines) {
    return (
      <SettingsSection title={t('settings.machines.others.title')} info={t('settings.machines.description')} settingsItem="machines.list">
        <p className="typography-meta text-muted-foreground">{t('settings.machines.policyOff')}</p>
      </SettingsSection>
    );
  }
  if (!windows && hubOff) return null;

  return (
    <SettingsSection
      title={t('settings.machines.others.title')}
      info={t('settings.machines.description')}
      headerAction={canAdd ? <AddMachineButton onAdd={onAdd} /> : undefined}
      settingsItem="machines.list"
      contentClassName="space-y-3"
    >
      {failureText && (
        <div role="status" className="typography-meta text-destructive">
          <p dir="auto">{failureText.text}</p>
          {failureText.diagnostic && <p className="whitespace-pre-wrap break-words text-muted-foreground" dir="ltr">{failureText.diagnostic}</p>}
        </div>
      )}
      {loading && rows.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.loading')}</p>}
      {!loading && rows.length === 0 && pendingAccountMachines.length === 0 && accountOnlyComputers.length === 0 && (
        <div className="space-y-1 typography-meta text-muted-foreground">
          <p>{t('settings.machines.empty')}</p>
          {hasAccount && <p>{t('settings.machines.emptyAccount')}</p>}
          {onConnectPhone && <SettingsInlineLink onClick={onConnectPhone}>{t('settings.machines.devices.connectPhoneAction')}</SettingsInlineLink>}
        </div>
      )}
      {(rows.length > 0 || pendingAccountMachines.length > 0 || accountOnlyComputers.length > 0) && (
        <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
          {rows.map((row) => {
            const hubMachine = row.machine?.linked ? row.machine : null;
            const { serverId } = row;
            const account = serverId ? accountDevices.get(serverId) : undefined;
            return (
              <MachineRow
                key={row.key}
                machine={row.machine}
                controls={windows ? row.hosts.map(windows.controlsFor) : []}
                listedOnOtherServer={row.machine && row.hosts.length > 0 ? windows?.otherServerName : undefined}
                onChange={applyChange}
                onPairAgain={onAdd}
                account={account ?? (accountStatusKnown && serverId ? null : undefined)}
                accountPending={Boolean(serverId) && accountStatusLoading}
                onSetUpAccount={hasAccount && hubMachine && hubMachine.reach === 'online' ? () => setAccountFor({ machine: hubMachine, autoStart: false }) : undefined}
                accountWindow={accountWindowFor(serverId)}
                accountLink={row.machine ? undefined : accountLinks.find(({ machine }) => machine.serverId === serverId)}
              />
            );
          })}
          {pendingAccountMachines.map((link) => (
            <AccountMachineRow
              key={link.machine.deviceId}
              {...link}
              accountWindow={accountWindowFor(link.machine.serverId)}
              account={link.machine.serverId ? accountDevices.get(link.machine.serverId) : undefined}
            />
          ))}
          {accountOnlyComputers.map(([serverId, device]) => (
            <AccountMachineRow
              key={device.deviceId}
              machine={{ name: device.name, serverId, state: 'not-connected', error: null }}
              accountWindow={accountWindowFor(serverId)}
              account={accountDevices.get(serverId)}
            />
          ))}
        </div>
      )}
      {webAdding && (
        <AddMachineDialog
          onClose={onWebAddingDone}
          onAdded={(machine, updated, installed) => {
            onWebAddingDone();
            applyChange(machine.id, () => machine);
            if (updated) toast.success(t('settings.machines.renewed', { name: machine.name }));
            if (hasAccount && !updated) setAccountFor({ machine, autoStart: installed });
          }}
        />
      )}
      {accountFor && accountTargetVerified && <MachineAccountDialog machine={accountFor.machine} autoStart={accountFor.autoStart} onClose={() => { setAccountFor(null); reload(); }} />}
      {windows && <AccountKeysDialog />}
    </SettingsSection>
  );
}

function AddMachineButton({ onAdd }: { onAdd: () => void }) {
  const { t } = useI18n();
  return (
    <Button type="button" size="sm" variant="outline" onClick={onAdd} data-settings-item="machines.add">
      <Icon name="add" className="size-4" />
      {t('settings.machines.add.short')}
    </Button>
  );
}
