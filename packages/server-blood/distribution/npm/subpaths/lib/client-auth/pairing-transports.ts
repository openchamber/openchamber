import os from 'node:os';
import { binding } from '../../native.js';
import { isNetworkExposedBindHost, readAdvertisedLanUrl } from '../security/bind-host.js';
import type { createPairingTransports as Factory } from '../../../contracts/lib/client-auth/pairing-transports.js';

const address = binding<(value: string | undefined, ipv4: RegExp) => string | null>('account.lanAddress');
export const createPairingTransports: typeof Factory = (host, port, blocked) => {
  const advertised = readAdvertisedLanUrl();
  const resolveDirectLanUrls: ReturnType<typeof Factory>['resolveDirectLanUrls'] = req => {
    if (advertised) return [advertised];
    const active = port();
    const urls = new Set<string>();
    const add = (value: string | null) => {
      if (value) urls.add(`http://${value.includes(':') ? `[${value}]` : value}:${active}`);
    };
    if (isNetworkExposedBindHost(host)) {
      add(address(req?.socket?.localAddress, /^\d+\.\d+\.\d+\.\d+$/));
      try {
        for (const entries of Object.values(os.networkInterfaces())) {
          for (const entry of entries ?? []) if (entry.family === 'IPv4' && !entry.internal) add(entry.address);
        }
      } catch { return [...urls]; }
    } else if (host && !['127.0.0.1', 'localhost', '::1'].includes(host.toLowerCase())) add(host);
    return [...urls];
  };
  return {
    resolveDirectLanUrls,
    resolvePairingTransports: req => ({
      local: `http://127.0.0.1:${port()}`, lan: resolveDirectLanUrls(req)[0] ?? null, relayAvailable: !blocked(),
    }),
  };
};
