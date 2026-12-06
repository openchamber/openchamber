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
import { AddMachineDialog } from './AddMachineDialog';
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
  const { machines, error, applyChange } = useMachineList();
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
        {machines?.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.empty')}</p>}
        {machines?.map((machine) => <MachineRow key={machine.id} machine={machine} onChange={applyChange} />)}
      </SettingsSection>
      <SettingsSection title={t('settings.machines.thisComputer')}>
        <AgentSlotsField />
        <AutoIncludesLocalField />
        <ProjectsFolderField />
      </SettingsSection>
      {adding && (
        <AddMachineDialog
          onClose={() => setAdding(false)}
          onAdded={(machine, updated) => {
            setAdding(false);
            applyChange(machine.id, () => machine);
            if (updated) toast.success(t('settings.machines.renewed', { name: machine.name }));
          }}
        />
      )}
    </SettingsPageLayout>
  );
}
