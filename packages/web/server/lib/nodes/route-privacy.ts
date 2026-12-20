import type { NodeRoute } from './registry.js';

const LOOPBACK = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3})$/;

export const INSECURE_FILE_ROUTE = 'Files go only over HTTPS, SSH or the relay. The machine is reached over plain HTTP right now.';

export function routeCarriesSecrets(route: NodeRoute | null | undefined): boolean {
  if (route?.kind !== 'direct') return route?.kind === 'forward' || route?.kind === 'ssh' || route?.kind === 'relay';
  const url = URL.parse(route.url);
  return Boolean(url && (url.protocol === 'https:' || url.protocol === 'http:' && LOOPBACK.test(url.hostname)));
}
