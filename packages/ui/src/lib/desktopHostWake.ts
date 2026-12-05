import { relayWakeOnce, type RelayWake } from '@/lib/account/relayWake';
import { getLocalDesktopOrigin } from '@/lib/desktopCurrentHost';
import { desktopLocalClientTokenGet, probeRelayDesktopHost, type DesktopHostRelay } from '@/lib/desktopHosts';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';

export const desktopHostRelayWake = (instanceId: string | undefined): RelayWake | undefined => {
  if (!instanceId) return undefined;
  return relayWakeOnce(async () => {
    const origin = getLocalDesktopOrigin();
    const token = await desktopLocalClientTokenGet();
    if (!origin || !token) return false;
    const response = await fetchBypassingRuntimeBridge(new URL('/api/openchamber-account/wake', origin), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ instanceId }),
    });
    return response.status === 202;
  });
};

export const wakeAndProbeRelayDesktopHost = async (
  relay: DesktopHostRelay,
  instanceId: string | undefined,
  options: Parameters<typeof probeRelayDesktopHost>[1],
): ReturnType<typeof probeRelayDesktopHost> => {
  await desktopHostRelayWake(instanceId)?.();
  return probeRelayDesktopHost(relay, options);
};
