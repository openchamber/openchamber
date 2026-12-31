import { binding } from '../../native.js';
import { loopbackHttpPermitted } from './loopback-http.js';
import { isPrivateNetworkHost } from '../source-control/private-network-host.js';

const form = binding<(value: string) => boolean | null>('git.endpointForm');
const accept = binding<(url: URL, path: string, http: boolean, name: boolean) => boolean>('git.endpointUrl');
export type EndpointRules = { httpsName?: boolean; confirmedHttp?: readonly string[] };
export function capture(match: RegExpMatchArray, index: number) {
  const result = match[index];
  if (result === undefined) throw new TypeError('Matched Git endpoint capture is missing');
  return result;
}
export function isSafeTransferEndpoint(value: string, providers: Parameters<typeof loopbackHttpPermitted>[1] = null,
  { httpsName = false, confirmedHttp = [] }: EndpointRules = {}) {
  const quick = form(value);
  if (quick !== null) return quick;
  const url = URL.parse(value);
  if (!url) return false;
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return false; }
  const http = url.protocol === 'http:' && (loopbackHttpPermitted(url.hostname, providers) ||
    (isPrivateNetworkHost(url.hostname) && confirmedHttp.includes(url.origin)));
  return accept(url, path, http, httpsName);
}
