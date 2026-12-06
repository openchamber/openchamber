import { relayWakeOnce, type RelayWake } from '@/lib/account/relayWake';
import { accountStatusSchema } from '@/lib/account/status';
import { getLocalDesktopOrigin } from '@/lib/desktopCurrentHost';
import { desktopLocalClientTokenGet, probeRelayDesktopHost, type DesktopHostRelay } from '@/lib/desktopHosts';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';

const localAccounts = new Map<string, Promise<boolean>>();

const localAccountsAvailable = (origin: string, token: string): Promise<boolean> => {
  const known = localAccounts.get(origin);
  if (known) return known;
  const asked = fetchBypassingRuntimeBridge(new URL('/api/openchamber-account/status', origin), {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }).then(async (response) => {
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(`The local server answered the account status with ${response.status}`);
    return accountStatusSchema.parse(await response.json()).available;
  });
  localAccounts.set(origin, asked);
  return asked.catch(() => {
    localAccounts.delete(origin);
    return false;
  });
};

export const desktopHostRelayWake = (instanceId: string | undefined): RelayWake | undefined => {
  if (!instanceId) return undefined;
  return relayWakeOnce(async () => {
    const origin = getLocalDesktopOrigin();
    const token = await desktopLocalClientTokenGet();
    if (!origin || !token || !(await localAccountsAvailable(origin, token))) return false;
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
