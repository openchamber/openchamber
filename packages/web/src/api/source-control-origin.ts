import type { SourceControlIdentity } from '@openchamber/ui/lib/api/types';
import { isLoopbackOriginHost, isPrivateNetworkHost } from '../../server/lib/source-control/private-network-host.js';

export const normalizeOriginIdentity = (identity: SourceControlIdentity, label: string): SourceControlIdentity => {
  const raw = identity.instance.trim();
  let url: URL;
  try {
    url = new URL(raw.includes('://') ? raw : `https://${raw}`);
  } catch {
    throw new Error(`Invalid source control instance: ${identity.instance}`);
  }
  const httpAllowed = isLoopbackOriginHost(url.hostname) || isPrivateNetworkHost(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')
    || (url.protocol !== 'https:' && !(url.protocol === 'http:' && httpAllowed))) {
    throw new Error(`Invalid ${label} instance: ${identity.instance}`);
  }
  return { provider: identity.provider, instance: url.origin };
};
