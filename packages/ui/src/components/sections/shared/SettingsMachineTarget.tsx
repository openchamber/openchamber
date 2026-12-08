import React from 'react';
import { Button } from '@/components/ui/button';
import { MachineCredentialLock, useMachineSettingsSupport } from '@/hooks/useMachineSettingsSupport';
import { SettingsDirectoryContext } from '@/hooks/useSettingsDirectory';
import { useI18n } from '@/lib/i18n';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { SettingsTargetAreaContext, type SettingsTargetArea, useSettingsTarget } from '@/lib/settings/machine-target';
import { SettingsPageLayout } from './SettingsPageLayout';
import { SettingsProjectSelector } from './SettingsProjectSelector';

export function SettingsMachineTarget({ area, children, scope }: { area: SettingsTargetArea; children: React.ReactNode; scope: 'checkout' | 'machine' }) {
  return <SettingsTargetAreaContext.Provider value={area}><MachineTargetGate area={area} scope={scope}>{children}</MachineTargetGate></SettingsTargetAreaContext.Provider>;
}

function MachineTargetGate({ area, children, scope }: { area: SettingsTargetArea; children: React.ReactNode; scope: 'checkout' | 'machine' }) {
  const { t } = useI18n();
  const target = useSettingsTarget(area, scope);
  const { machine } = target;
  const machineName = useNodesStore((state) => machine ? state.nodes.get(machine)?.name || machine : null);
  const { support, retry } = useMachineSettingsSupport(machine, target.available);
  if (!target.available) return (
    <SettingsPageLayout>
      {target.directory && <SettingsProjectSelector className="mb-3 w-56 max-w-full" />}
      <p className="text-muted-foreground" role="status">{machineName ?? t('settings.machines.thisComputer')}: {t('common.unavailable')}</p>
    </SettingsPageLayout>
  );
  if (machine && support?.machine !== machine) return null;
  if (machine && support?.status === 'failed') return <div className="px-4" role="status">{t('common.unavailable')} <Button size="sm" variant="ghost" onClick={retry}>{t('settings.machines.retry')}</Button></div>;
  if (machine && support?.status === 'unsupported') return <p className="px-4 text-muted-foreground" role="status">{t('settings.machines.error.needs_update')}</p>;
  return (
    <MachineCredentialLock.Provider key={JSON.stringify([getRuntimeKey(), target.routeDirectory])} value={machine && support?.enterpriseMode !== false ? machineName : null}>
      <SettingsDirectoryContext.Provider value={target.routeDirectory}>{children}</SettingsDirectoryContext.Provider>
    </MachineCredentialLock.Provider>
  );
}
