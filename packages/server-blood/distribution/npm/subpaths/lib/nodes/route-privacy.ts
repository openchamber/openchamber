import type { NodeRoute } from './registry.js';

export const INSECURE_FILE_ROUTE = 'Files go only over HTTPS, SSH or the relay. The machine is reached over plain HTTP right now.';

export function routeCarriesSecrets(route?: NodeRoute | null) {
  switch (route?.kind) {
    case 'forward':
    case 'relay':
    case 'ssh':
      return true;
    case 'direct': {
      const url = URL.parse(route.url);
      return url?.protocol === 'https:' ||
        (url?.protocol === 'http:' && /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3})$/.test(url.hostname));
    }
    default: return false;
  }
}
