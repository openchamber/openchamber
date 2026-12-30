import os from 'node:os';
import { isNetworkExposedBindHost, readAdvertisedLanUrl } from '../security/bind-host.js';
import { isString } from '../shared/object-guards.js';
import type { Request } from '../shared/http-contracts.js';

const requestReachedLanAddress = (req: Request | null) => {
  const raw = isString(req?.socket?.localAddress) ? req.socket.localAddress : '';
  const address = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(address)) return null;
  if (address.startsWith('127.')) return null;
  return address;
};

export const createPairingTransports = (
  effectiveBindHost: string,
  getActivePort: () => number,
  relayBlockedByEnterprise: () => boolean,
) => {
  const advertisedLanUrl = readAdvertisedLanUrl();
  const resolveDirectLanUrls = (req: Request | null) => {
    if (advertisedLanUrl) return [advertisedLanUrl];
    const activePort = getActivePort();
    const urls: string[] = [];
    const push = (host: string | null | undefined) => {
      if (!isString(host) || !host) return;
      const url = `http://${host.includes(':') ? `[${host}]` : host}:${activePort}`;
      if (!urls.includes(url)) urls.push(url);
    };
    if (isNetworkExposedBindHost(effectiveBindHost)) {
      push(requestReachedLanAddress(req));
      try {
        for (const list of Object.values(os.networkInterfaces())) {
          for (const entry of (list || [])) {
            if (entry.family === 'IPv4' && !entry.internal) push(entry.address);
          }
        }
      } catch {
        return urls;
      }
    } else {
      const h = String(effectiveBindHost || '').toLowerCase();
      if (h && h !== '127.0.0.1' && h !== 'localhost' && h !== '::1') push(effectiveBindHost);
    }
    return urls;
  };
  const resolvePairingTransports = (req: Request) => ({
    local: `http://127.0.0.1:${getActivePort()}`,
    lan: resolveDirectLanUrls(req)[0] ?? null,
    relayAvailable: !relayBlockedByEnterprise(),
  });
  return { resolvePairingTransports, resolveDirectLanUrls };
};
