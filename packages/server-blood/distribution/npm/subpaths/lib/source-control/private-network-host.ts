import { isPrivateNetworkHost as clientPrivateHost } from '@openchamber/ui/src/lib/source-control/privateNetworkHost.ts';

export function isPrivateNetworkHost(hostname: string) {
  return clientPrivateHost(String(hostname));
}
const loopback = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export function isLoopbackOriginHost(hostname: string) {
  return loopback.has(String(hostname).toLowerCase());
}
