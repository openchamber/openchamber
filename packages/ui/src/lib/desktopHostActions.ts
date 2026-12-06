
import { takePendingDesktopHostActions } from '@/lib/desktop';
import { runtimeKeyForDesktopHost } from '@/lib/desktopCurrentHost';
import { machineRefusalCodeSchema, type AccountMachine, type MachineConnectOutcome, type MachineGrant } from '@/lib/account/machines';
import { desktopHostsGet, desktopHostsSet, getDesktopHostApiUrl, importDesktopHostFromAccount, importDesktopHostPairing, normalizeHostUrl, type DesktopHost, type DesktopHostImport } from '@/lib/desktopHosts';
import { restoreDesktopRelayRuntime } from '@/lib/desktopRelayRestore';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';

type HostActionFailure = 'invalid-link' | 'unreachable' | 'failed';

const failureOf = (message: string): HostActionFailure => {
  if (message === 'invalid-connect-link') return 'invalid-link';
  if (message === 'pairing-redeem-failed') return 'unreachable';
  return 'failed';
};

export const activateDesktopHost = async (hostId: string, options?: { reconnectActive?: boolean }): Promise<void> => {
  const host = (await desktopHostsGet()).hosts.find((entry) => entry.id === hostId);
  if (!host) throw new Error('host-not-found');
  if (host.relay) {
    await restoreDesktopRelayRuntime(host.id, options);
    return;
  }
  const apiBaseUrl = normalizeHostUrl(getDesktopHostApiUrl(host));
  if (!apiBaseUrl) throw new Error('host-not-found');
  switchRuntimeEndpoint({
    apiBaseUrl,
    clientToken: host.clientToken || null,
    requestHeaders: host.requestHeaders || null,
    runtimeKey: runtimeKeyForDesktopHost(host),
    sshForwarded: host.sshForwarded === true,
  });
};

const importAndActivate = async (importHost: (hosts: DesktopHost[]) => Promise<DesktopHostImport>): Promise<void> => {
  const config = await desktopHostsGet();
  const imported = await importHost(config.hosts);
  await desktopHostsSet({
    hosts: imported.hosts,
    defaultHostId: config.defaultHostId || imported.hostId,
    initialHostChoiceCompleted: true,
  });
  await activateDesktopHost(imported.hostId, { reconnectActive: true });
};

const pairAndActivate = (link: string): Promise<void> =>
  importAndActivate((hosts) => importDesktopHostPairing(link, hosts));

export type DesktopAccountConnectOutcome = MachineConnectOutcome;

export const connectDesktopAccountMachine = async (machine: AccountMachine, granted: MachineGrant): Promise<DesktopAccountConnectOutcome> => {
  try {
    await importAndActivate((hosts) => importDesktopHostFromAccount(machine, granted, hosts));
    return 'connected';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[desktop] account machine connect failed', message);
    const refusal = machineRefusalCodeSchema.safeParse(message);
    if (refusal.success) return refusal.data;
    return message === 'account-grant-rejected' ? 'rejected' : 'unreachable';
  }
};

export const runPendingDesktopHostActions = async (
  onFailure: (failure: HostActionFailure) => void,
): Promise<void> => {
  const actions = await takePendingDesktopHostActions();
  for (const action of actions) {
    try {
      if (action.type === 'pairing') await pairAndActivate(action.link);
      else await activateDesktopHost(action.hostId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn('[desktop] host action failed', action.type, message);
      onFailure(failureOf(message));
    }
  }
};
