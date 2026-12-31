import { isLoopbackOriginHost, isPrivateNetworkHost } from './private-network-host.js';

export function isInsecureHttpOrigin(origin: string) {
  const url = URL.parse(origin);
  return url?.protocol === 'http:' && !isLoopbackOriginHost(url.hostname);
}

export function normalizeOriginInstance(
  value: string | undefined, { label, privateHttp = false }: { label: string; privateHttp?: boolean },
) {
  const input = typeof value === 'string' ? value.trim() : '';
  if (!input) throw new Error(`${label} instance is required`);
  const url = URL.parse(input.includes('://') ? input : `https://${input}`);
  if (!url) throw new Error(`Invalid ${label} instance URL`);
  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new Error(`${label} instance must be an origin`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' &&
    (isLoopbackOriginHost(url.hostname) || (privateHttp && isPrivateNetworkHost(url.hostname))))) {
    throw new Error(`${label} instances must use HTTPS`);
  }
  return url.origin;
}

export function ownedOriginInstance({ host, port, knownInstances }: {
  host: string; port?: number; knownInstances: string[];
}) {
  const hostname = String(host ?? '').toLowerCase();
  for (const origin of knownInstances) {
    const url = URL.parse(origin);
    if (url?.hostname !== hostname) continue;
    if (port === undefined || port === Number(url.port || (url.protocol === 'http:' ? 80 : 443))) return origin;
  }
  return null;
}
