import type { SourceControlIdentity } from '@openchamber/ui/lib/api/types';
import { isPrivateNetworkHost } from '@openchamber/ui/lib/source-control/privateNetworkHost';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export const normalizeOriginIdentity = (identity: SourceControlIdentity, label: string): SourceControlIdentity => {
  const raw = identity.instance.trim();
  let url: URL;
  try {
    url = new URL(raw.includes('://') ? raw : `https://${raw}`);
  } catch {
    throw new Error(`Invalid source control instance: ${identity.instance}`);
  }
  const httpAllowed = LOOPBACK_HOSTS.has(url.hostname) || isPrivateNetworkHost(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')
    || (url.protocol !== 'https:' && !(url.protocol === 'http:' && httpAllowed))) {
    throw new Error(`Invalid ${label} instance: ${identity.instance}`);
  }
  return { provider: identity.provider, instance: url.origin };
};
