import React from 'react';
import { SettingsCheckboxRow, SettingsFieldRow, SettingsSection, SETTINGS_NUMBER_INPUT_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/number-input';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { useAgentSlots } from '@/hooks/useAgentSlots';
import { useAutoIncludesLocal } from '@/hooks/useAutoIncludesLocal';
import { useMachineList } from '@/hooks/useMachineList';
import { useRefreshStaleWindows } from '@/hooks/useRefreshStaleWindows';
import type { DesktopHost } from '@/lib/desktopHosts';
import { useI18n } from '@/lib/i18n';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import { useAccountMachineSource } from '@/hooks/useAccountMachineSource';
import type { Machine } from '@/lib/locations/nodes-api';
import { AccountMachineRow } from './AccountMachineRow';
import { AddMachineDialog } from './AddMachineDialog';
import { MachineAccountDialog } from './MachineAccountDialog';
import { MachineRow, type MachineWindowControls } from './MachineRow';
import { ProjectsFolderField } from './ProjectsFolderField';
import { machineRequestErrorText } from './machine-error';
import { joinMachineRows } from './machine-rows';

export interface DesktopWindows {
  hosts: DesktopHost[];
  loading: boolean;
  refresh: () => void;
  controlsFor: (host: DesktopHost) => MachineWindowControls;
}

function AgentSlotsField() {
  const { t } = useI18n();
  const { slots, loadFailed, saving, save } = useAgentSlots();
  return (
    <SettingsFieldRow label={t('settings.machines.slots.label')} info={t('settings.machines.slots.info')} settingsItem="machines.agent-slots">
      <NumberInput
        value={slots}
        min={1}
        max={64}
        disabled={slots === undefined || saving}
        deferExternalValueWhileFocused
        aria-label={t('settings.machines.slots.label')}
        className={SETTINGS_NUMBER_INPUT_CLASS}
        onValueChange={(value) => void save(value)}
      />
      {loadFailed && <p role="status" className="typography-meta text-destructive">{t('settings.machines.slots.loadFailed')}</p>}
    </SettingsFieldRow>
  );
}

function AutoIncludesLocalField() {
  const { t } = useI18n();
  const { included, loadFailed, saving, save } = useAutoIncludesLocal();
  return (
    <SettingsCheckboxRow
      checked={included ?? true}
      disabled={included === undefined || saving}
      onChange={(next) => void save(next)}
      label={t('settings.machines.autoLocal.label')}
      info={t('settings.machines.autoLocal.info')}
      settingsItem="machines.auto-local"
      footer={loadFailed ? <p role="status" className="typography-meta text-destructive">{t('settings.machines.autoLocal.loadFailed')}</p> : undefined}
    />
  );
}

export function ThisComputerSection({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  if (!remoteMachines && !children) return null;
  return (
    <SettingsSection title={t('settings.machines.thisComputer')}>
      {remoteMachines && (
        <>
          <AgentSlotsField />
          <AutoIncludesLocalField />
          <ProjectsFolderField />
        </>
      )}
      {children}
    </SettingsSection>
  );
}

export function MachinesSection({ windows, onAdd }: { windows?: DesktopWindows; onAdd?: () => void }) {
  const { t } = useI18n();
  const remoteMachines = useEnterprisePolicyStore((state) => state.remoteMachines);
  const [adding, setAdding] = React.useState(false);
  const [accountFor, setAccountFor] = React.useState<{ machine: Machine; autoStart: boolean } | null>(null);
  const hasAccount = useOpenChamberAccountStore((state) => state.status?.available === true && state.status.accounts.length > 0);
  const { machines, error, applyChange } = useMachineList(remoteMachines);
  const accountMachines = useAccountMachineSource(hasAccount && remoteMachines);
  const listedServerIds = new Set(machines?.map((machine) => machine.serverId) ?? []);
  const accountServerIds = new Set(accountMachines.machines.flatMap((machine) => (machine.serverId ? [machine.serverId] : [])));
  const accountTargetVerified = accountFor !== null && machines?.find((machine) => machine.id === accountFor.machine.id)?.reach !== 'refused';
  const pendingAccountMachines = accountMachines.machines.filter((machine) => machine.nodeId === null && !listedServerIds.has(machine.serverId ?? ''));
  const failureText = remoteMachines && error ? machineRequestErrorText(t, error, 'settings.machines.loadFailed') : null;
  const rows = joinMachineRows(remoteMachines ? machines ?? [] : [], windows?.hosts ?? []);
  const loading = (remoteMachines && machines === null && !error) || windows?.loading === true;
  useRefreshStaleWindows(remoteMachines ? machines : null, windows?.hosts ?? [], windows?.refresh);
  if (!windows && !remoteMachines) return null;

  return (
    <SettingsSection
      title={t('settings.machines.title')}
      info={t('settings.machines.description')}
      settingsItem="machines.list"
      headerAction={(
        <Button type="button" size="xs" className="!font-normal" onClick={() => (onAdd ? onAdd() : setAdding(true))} data-settings-item="machines.add">
          <Icon name="add" className="h-3.5 w-3.5" />
          {t('settings.machines.add.title')}
        </Button>
      )}
    >
      {failureText && (
        <div role="status" className="typography-meta text-destructive">
          <p dir="auto">{failureText.text}</p>
          {failureText.diagnostic && <p className="whitespace-pre-wrap break-words text-muted-foreground" dir="ltr">{failureText.diagnostic}</p>}
        </div>
      )}
      {loading && rows.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.loading')}</p>}
      {!loading && rows.length === 0 && pendingAccountMachines.length === 0 && (
        <div className="space-y-1 typography-meta text-muted-foreground">
          <p>{t('settings.machines.empty')}</p>
          {hasAccount && <p>{t('settings.machines.emptyAccount')}</p>}
        </div>
      )}
      {rows.map((row) => {
        const hubMachine = row.machine?.linked ? row.machine : null;
        return (
          <MachineRow
            key={row.key}
            machine={row.machine}
            controls={windows ? row.hosts.map(windows.controlsFor) : []}
            onChange={applyChange}
            fromAccount={row.machine ? accountServerIds.has(row.machine.serverId) : false}
            onSetUpAccount={hasAccount && hubMachine ? () => setAccountFor({ machine: hubMachine, autoStart: false }) : undefined}
          />
        );
      })}
      {pendingAccountMachines.map((machine) => (
        <AccountMachineRow
          key={machine.deviceId}
          machine={machine}
          busy={accountMachines.connecting === machine.serverId}
          onConnect={() => { if (machine.serverId) void accountMachines.connect(machine.serverId); }}
        />
      ))}
      {adding && (
        <AddMachineDialog
          onClose={() => setAdding(false)}
          onAdded={(machine, updated, installed) => {
            setAdding(false);
            applyChange(machine.id, () => machine);
            if (updated) toast.success(t('settings.machines.renewed', { name: machine.name }));
            if (hasAccount && !updated) setAccountFor({ machine, autoStart: installed });
          }}
        />
      )}
      {accountFor && accountTargetVerified && <MachineAccountDialog machine={accountFor.machine} autoStart={accountFor.autoStart} onClose={() => setAccountFor(null)} />}
    </SettingsSection>
  );
}
