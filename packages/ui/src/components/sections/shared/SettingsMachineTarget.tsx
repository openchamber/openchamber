import React from 'react';
import { MachineCredentialLock, useMachineSettingsSupport } from '@/hooks/useMachineSettingsSupport';
import { SettingsDirectoryContext } from '@/hooks/useSettingsDirectory';
import { GuestMachine } from '@/lib/guests/GuestMachine';
import { useI18n } from '@/lib/i18n';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { SettingsTargetAreaContext, type SettingsTargetArea, useSettingsTarget } from '@/lib/settings/machine-target';
import { retryMachine } from '@/lib/locations/nodes-api';
import { refreshRecentGlobalSessions } from '@/stores/useGlobalSessionsStore';
import { type MachineUnavailableReason, SettingsMachineUnavailable } from './SettingsMachineUnavailable';

export function SettingsMachineTarget({ area, children, scope }: { area: SettingsTargetArea; children: React.ReactNode; scope: 'checkout' | 'machine' }) {
  return <SettingsTargetAreaContext.Provider value={area}><MachineTargetGate area={area} scope={scope}>{children}</MachineTargetGate></SettingsTargetAreaContext.Provider>;
}

function MachineTargetGate({ area, children, scope }: { area: SettingsTargetArea; children: React.ReactNode; scope: 'checkout' | 'machine' }) {
  const { t } = useI18n();
  const target = useSettingsTarget(area, scope);
  const { machine } = target;
  const node = useNodesStore((state) => machine ? state.nodes.get(machine) : undefined);
  const machineName = machine ? node?.name || machine : null;
  const { support, retry } = useMachineSettingsSupport(machine, target.available);
  const unavailable = (reason: MachineUnavailableReason) => (
    <SettingsMachineUnavailable area={area} machine={machine} name={machineName ?? t('settings.machines.thisComputer')} reason={reason} onRetry={() => {
      if (machine) void retryMachine(machine).catch(() => undefined).then(() => refreshRecentGlobalSessions());
      else if (!target.available) void refreshRecentGlobalSessions();
      retry();
    }} />
  );
  if (!target.available) {
    if (target.pending || (machine && node?.reach === 'checking')) return null;
    if (machine && node?.reach !== 'online') return unavailable(node?.reach === 'needs_update' ? 'outdated' : node?.reach === 'refused' ? 'forbidden' : 'offline');
    return unavailable(machine && node?.projectsKnown === false ? 'failed' : 'checkout');
  }
  if (machine && support?.machine !== machine) return null;
  if (machine && support?.status === 'failed') return unavailable('failed');
  if (machine && support?.status === 'forbidden') return unavailable('forbidden');
  if (machine && support?.status === 'unsupported') return unavailable('outdated');
  return (
    <MachineCredentialLock.Provider key={JSON.stringify([getRuntimeKey(), target.routeDirectory])} value={machine && support?.enterpriseMode !== false ? machineName : null}>
      <SettingsDirectoryContext.Provider value={target.routeDirectory}><GuestMachine nodeId={machine}>{children}</GuestMachine></SettingsDirectoryContext.Provider>
    </MachineCredentialLock.Provider>
  );
}
