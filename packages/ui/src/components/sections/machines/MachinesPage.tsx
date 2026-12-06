import React from 'react';
import { SettingsPageLayout } from '@/components/sections/shared/SettingsPageLayout';
import { SettingsCheckboxRow, SettingsFieldRow, SettingsSection, SETTINGS_NUMBER_INPUT_CLASS } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/number-input';
import { toast } from '@/components/ui';
import { useAgentSlots } from '@/hooks/useAgentSlots';
import { useAutoIncludesLocal } from '@/hooks/useAutoIncludesLocal';
import { useMachineList } from '@/hooks/useMachineList';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';
import type { Machine } from '@/lib/locations/nodes-api';
import { AddMachineDialog } from './AddMachineDialog';
import { MachineAccountDialog } from './MachineAccountDialog';
import { AccountMachineRow } from './AccountMachineRow';
import { useAccountMachineSource } from '@/hooks/useAccountMachineSource';
import { MachineRow } from './MachineRow';
import { ProjectsFolderField } from './ProjectsFolderField';
import { machineRequestErrorText } from './machine-error';

export function MachinesPage() {
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  return <MachinesSettings key={runtimeKey} />;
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

function MachinesSettings() {
  const { t } = useI18n();
  const [adding, setAdding] = React.useState(false);
  const [accountFor, setAccountFor] = React.useState<{ machine: Machine; autoStart: boolean } | null>(null);
  const hasAccount = useOpenChamberAccountStore((state) => state.status?.available === true && state.status.accounts.length > 0);
  const { machines, error, applyChange } = useMachineList();
  const accountMachines = useAccountMachineSource(hasAccount);
  const listedServerIds = new Set(machines?.map((machine) => machine.serverId) ?? []);
  const accountServerIds = new Set(accountMachines.machines.flatMap((machine) => (machine.serverId ? [machine.serverId] : [])));
  const failureText = error ? machineRequestErrorText(t, error, 'settings.machines.loadFailed') : null;

  return (
    <SettingsPageLayout title={t('settings.machines.title')} description={t('settings.machines.description')} showSaveStatus>
      <SettingsSection
        title={t('settings.machines.title')}
        settingsItem="machines.list"
        headerAction={<Button size="sm" onClick={() => setAdding(true)} data-settings-item="machines.add">{t('settings.machines.add.title')}</Button>}
      >
        {failureText && (
          <div role="status" className="typography-meta text-destructive">
            <p dir="auto">{failureText.text}</p>
            {failureText.diagnostic && <p className="whitespace-pre-wrap break-words text-muted-foreground" dir="ltr">{failureText.diagnostic}</p>}
          </div>
        )}
        {machines === null && !error && <p className="typography-meta text-muted-foreground">{t('settings.machines.loading')}</p>}
        {machines?.length === 0 && accountMachines.machines.every((machine) => machine.state === 'connected' || machine.state === 'not-a-server') && <p className="typography-meta text-muted-foreground">{t('settings.machines.empty')}</p>}
        {machines?.map((machine) => (
          <MachineRow
            key={machine.id}
            machine={machine}
            onChange={applyChange}
            fromAccount={accountServerIds.has(machine.serverId)}
            onSetUpAccount={hasAccount ? () => setAccountFor({ machine, autoStart: false }) : undefined}
          />
        ))}
        {accountMachines.machines.filter((machine) => machine.nodeId === null && !listedServerIds.has(machine.serverId ?? '')).map((machine) => (
          <AccountMachineRow
            key={machine.deviceId}
            machine={machine}
            busy={accountMachines.connecting === machine.serverId}
            onConnect={() => { if (machine.serverId) void accountMachines.connect(machine.serverId); }}
          />
        ))}
      </SettingsSection>
      <SettingsSection title={t('settings.machines.thisComputer')}>
        <AgentSlotsField />
        <AutoIncludesLocalField />
        <ProjectsFolderField />
      </SettingsSection>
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
      {accountFor && <MachineAccountDialog machine={accountFor.machine} autoStart={accountFor.autoStart} onClose={() => setAccountFor(null)} />}
    </SettingsPageLayout>
  );
}
