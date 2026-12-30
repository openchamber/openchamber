import { desktopHostsGet, type DesktopHost } from '@/lib/desktopHosts';
import { desktopSshConnect, desktopSshStatus, SSH_CONNECT_CANCELLED_ERROR, type DesktopSshInstanceStatus } from '@/lib/desktopSsh';

const SSH_CONNECT_TIMEOUT_MS = 90_000;

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export const waitForSshReady = async (
  id: string,
  onUpdate: (status: DesktopSshInstanceStatus) => void,
): Promise<DesktopSshInstanceStatus> => {
  const deadline = Date.now() + SSH_CONNECT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const statuses = await desktopSshStatus(id).catch(() => []);
    const status = statuses.find((item) => item.id === id);
    if (status) {
      onUpdate(status);
      if (status.phase === 'ready') {
        return status;
      }
      if (status.phase === 'error') {
        throw new Error(status.detail || 'SSH connection failed');
      }
      if (status.phase === 'idle') {
        throw new Error(SSH_CONNECT_CANCELLED_ERROR);
      }
    }
    await sleep(700);
  }

  throw new Error('Timed out waiting for SSH connection');
};

export const connectDesktopSshHost = async (
  host: DesktopHost,
  options: { ready: boolean; onStatus: (status: DesktopSshInstanceStatus) => void },
): Promise<DesktopHost> => {
  if (!options.ready) {
    await desktopSshConnect(host.id);
    await waitForSshReady(host.id, options.onStatus);
  }
  const refreshed = (await desktopHostsGet()).hosts.find((entry) => entry.id === host.id);
  if (!refreshed) throw new Error('SSH host is no longer available');
  return refreshed;
};
