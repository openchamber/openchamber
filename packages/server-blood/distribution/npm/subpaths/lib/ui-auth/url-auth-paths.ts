import { binding } from '../../native.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import type * as API from '../../../contracts/lib/ui-auth/url-auth-paths.js';
export type { UrlAuthScope } from '../../../contracts/lib/ui-auth/url-auth-paths.js';

type PathRequest = Parameters<typeof API.canUseUrlAuthTokenForRequest>[0];
const allowed = binding<(path: string, method: string, socket: boolean, guest: string | undefined, uploads: string[]) => boolean>('uiAuth.urlAllowed');
const uploads = sourceControlProviderDescriptors.list().filter(({ capabilities }) => capabilities.uploads)
  .map(({ id }) => `/api/source-control/${id}/uploads/`);
function pathOf({ originalUrl, url, baseUrl, path }: PathRequest) {
  const address = URL.parse(originalUrl || url || '', 'http://localhost');
  if ((originalUrl || url) && address) return address.pathname;
  return baseUrl && path ? `${baseUrl}${path}`.replace(/\/+/g, '/') : path || '';
}
export const canUseUrlAuthTokenForRequest: typeof API.canUseUrlAuthTokenForRequest = (req, scope = null) => {
  const socket = String([req.headers?.upgrade].flat()[0] ?? '').toLowerCase() === 'websocket';
  return allowed(pathOf(req), (req.method ?? 'GET').toUpperCase(), socket, scope?.kind === 'guest' ? scope.id : undefined, uploads);
};
