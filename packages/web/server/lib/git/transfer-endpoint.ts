import { loopbackHttpPermitted } from './loopback-http.js';
import { isPrivateNetworkHost } from '../source-control/private-network-host.js';
import type { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';

export const capture = (match: RegExpMatchArray, index: number) => {
  const value = match[index];
  if (value === undefined) throw new TypeError('Matched Git endpoint capture is missing');
  return value;
};
export type EndpointRules = { httpsName?: boolean; confirmedHttp?: readonly string[] };
export const isSafeTransferEndpoint = (value: string, providers: typeof sourceControlProviderDescriptors | null = null, { httpsName = false, confirmedHttp = [] }: EndpointRules = {}) => {
  if (value.length > 4096 || /[\0-\x20\x7f]/.test(value)) return false;
  if (!value.includes('://')) {
    const match = value.match(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?:([^\s:\\]+)$/);
    return match !== null && !/[?#]/.test(value) && !capture(match, 1).startsWith('-')
      && capture(match, 1).split('/').every((part) => part && part !== '.' && part !== '..');
  }
  let parsed;
  let pathname;
  try {
    parsed = new URL(value);
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return false;
  }
  const plainHttp = parsed.protocol === 'http:' && (loopbackHttpPermitted(parsed.hostname, providers)
    || (isPrivateNetworkHost(parsed.hostname) && confirmedHttp.includes(parsed.origin)));
  return (['https:', 'ssh:'].includes(parsed.protocol) || plainHttp)
    && (!parsed.username || ((parsed.protocol === 'ssh:' || httpsName) && /^[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(parsed.username)))
    && !parsed.password && !parsed.search && !parsed.hash
    && Boolean(parsed.hostname) && Boolean(parsed.pathname) && parsed.pathname !== '/'
    && /^[\x20-\x5b\x5d-\x7e\u0080-\uffff]*$/.test(pathname)
    && pathname.split('/').slice(1).every((part) => part && part !== '.' && part !== '..');
};
