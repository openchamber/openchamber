import { isString } from '../shared/guards.js';
import { isLoopbackOriginHost, isPrivateNetworkHost } from './private-network-host.js';

export { isLoopbackOriginHost, isPrivateNetworkHost } from './private-network-host.js';

export const isInsecureHttpOrigin = (origin: string) => {
  let url;
  try { url = new URL(origin); } catch { return false; }
  return url.protocol === 'http:' && !isLoopbackOriginHost(url.hostname);
};

export function normalizeOriginInstance(value: string | undefined, { label, privateHttp = false }: { label: string; privateHttp?: boolean }) {
  const raw = isString(value) ? value.trim() : '';
  if (!raw) throw new Error(`${label} instance is required`);

  let url;
  try {
    url = new URL(raw.includes('://') ? raw : `https://${raw}`);
  } catch {
    throw new Error(`Invalid ${label} instance URL`);
  }

  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new Error(`${label} instance must be an origin`);
  }
  const httpAllowed = isLoopbackOriginHost(url.hostname) || (privateHttp && isPrivateNetworkHost(url.hostname));
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && httpAllowed)) {
    throw new Error(`${label} instances must use HTTPS`);
  }
  return url.origin;
}

const webPort = (url: URL) => Number(url.port || (url.protocol === 'http:' ? 80 : 443));

export function ownedOriginInstance({ host, port, knownInstances }: { host: string; port?: number; knownInstances: string[] }) {
  const name = String(host ?? '').toLowerCase();
  return knownInstances.find((origin) => {
    let url;
    try { url = new URL(origin); } catch { return false; }
    return url.hostname === name && (port === undefined || webPort(url) === port);
  }) ?? null;
}
