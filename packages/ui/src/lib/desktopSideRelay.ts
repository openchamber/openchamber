import { isElectronShell } from '@/lib/desktop';
import { runtimeKeyForDesktopHost } from '@/lib/desktopCurrentHost';
import { desktopHostsGet } from '@/lib/desktopHosts';
import { wakeAndProbeRelayDesktopHost } from '@/lib/desktopHostWake';
import { SideRelayError, type SavedRelayRoute } from '@/lib/relay/side-relay';
import { getRuntimeKey } from '@/lib/runtime-switch';

export const desktopSideRelay = async (): Promise<SavedRelayRoute | null> => {
  if (!isElectronShell()) return null;
  const runtimeKey = getRuntimeKey();
  const host = (await desktopHostsGet()).hosts.find((entry) => runtimeKeyForDesktopHost(entry) === runtimeKey);
  if (!host) return null;
  const { relay, instanceId } = host;
  if (!relay) return { openRelay: null };
  return {
    openRelay: async (token) => {
      const { status, tunnel } = await wakeAndProbeRelayDesktopHost(relay, instanceId, { keepTunnel: true, clientToken: token ?? null });
      if (!tunnel) throw new SideRelayError(`The relay is not usable: ${status}`, status === 'auth' ? 'pair-again' : 'unsent');
      return { client: tunnel, close: () => tunnel.close() };
    },
  };
};
