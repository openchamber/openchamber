import { desktopHostsGet } from '@/lib/desktopHosts';
import { desktopSshInstancesGet, desktopSshStatus, type DesktopSshInstanceStatus } from '@/lib/desktopSsh';

export const getSshStatusById = async (): Promise<Record<string, DesktopSshInstanceStatus>> => {
  const statuses = await desktopSshStatus().catch(() => []);
  const next: Record<string, DesktopSshInstanceStatus> = {};
  for (const status of statuses) next[status.id] = status;
  return next;
};

export const loadDesktopChoices = async () => {
  const [cfg, sshCfg, sshStatusMap] = await Promise.all([
    desktopHostsGet(),
    desktopSshInstancesGet().catch(() => ({ instances: [] })),
    getSshStatusById(),
  ]);
  const sshHostIds: Record<string, true> = {};
  for (const instance of sshCfg.instances) sshHostIds[instance.id] = true;
  return { cfg, sshHostIds, sshStatusMap };
};
