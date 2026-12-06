import React from 'react';
import { accountStorageBackend, type AccountKeys } from '@/lib/account/storage';
import type { ScheduledTask } from '@/lib/scheduledTasksApi';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

export type AccountDevices = { names: ReadonlyMap<string, string | null>; current: ReadonlySet<string> };

const NO_DEVICES: AccountDevices = { names: new Map(), current: new Set() };

export const accountDevicesOf = (accounts: readonly AccountKeys[]): AccountDevices => {
  const devices = accounts.flatMap((account) => account.devices);
  return {
    names: new Map(devices.map((device) => [device.id, device.name])),
    current: new Set(devices.filter((device) => device.current).map((device) => device.id)),
  };
};

export type OtherRunner = { id: string; name: string | null };

export const otherRunnerOf = (task: ScheduledTask, devices: AccountDevices | null): OtherRunner | null => {
  const runsOn = task.runsOn;
  if (!devices || !runsOn || task.loopFile || task.enabled || task.syncEnabled !== true || devices.current.has(runsOn)) return null;
  return { id: runsOn, name: devices.names.get(runsOn)?.trim() || null };
};

export const useAccountDevices = (tasks: readonly ScheduledTask[]): AccountDevices | null => {
  const accounts = useOpenChamberAccountStore((state) => state.status?.available === true);
  const wanted = accounts && tasks.some((task) => Boolean(task.runsOn));
  const [devices, setDevices] = React.useState<AccountDevices>(NO_DEVICES);
  React.useEffect(() => {
    if (!wanted) return undefined;
    let cancelled = false;
    void accountStorageBackend()
      .then((backend) => backend.keys())
      .then((answer) => { if (!cancelled) setDevices(accountDevicesOf(answer.accounts)); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [wanted]);
  return accounts ? devices : null;
};
