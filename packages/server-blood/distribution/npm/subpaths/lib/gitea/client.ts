import { binding } from '../../native.js';
import { classify, forgeFetch } from '../../forge-fetch.js';
import type { GiteaFailure, GiteaClientOptions, GiteaQuery } from '../../../contracts/lib/gitea/client.js';
export type * from '../../../contracts/lib/gitea/client.js';
type Factory = typeof import('../../../contracts/lib/gitea/client.js').createGiteaClient;
type Page = ReturnType<Factory>['page'];
const paginate = binding<(items: unknown, limit: number, page: number, total: string | null, link: string | null) =>
  Awaited<ReturnType<Page>> | null>('forges.page');

export class GiteaRequestError extends Error {
  declare status?: number;
  constructor(public kind: string, message: string, status: number | null = null) {
    super(message);
    this.name = 'GiteaRequestError';
    if (status !== null) this.status = status;
  }
}
export function classifyGiteaFailure(error: GiteaFailure | null | undefined) {
  return error instanceof GiteaRequestError && typeof error.kind === 'string' ? error.kind : classify(error);
}
export function createGiteaClient({ origin, label = 'Gitea', token, namespace = null, fetch, timeoutMs, delay }: GiteaClientOptions): ReturnType<Factory> {
  const send = forgeFetch(GiteaRequestError, false, origin, label, namespace, token ? `token ${token}` : null, fetch, timeoutMs, delay);
  const page: Page = async (path, query, { page = 1, limit = 50 } = {}) => {
    const { body, headers } = await send('GET', path, { ...query, page, limit });
    const result = paginate(body, limit, page, headers.get('x-total-count'), headers.get('link'));
    if (!result) throw new GiteaRequestError('provider-error', `${label} returned an invalid list`);
    return result;
  };
  const read = (mode: string) => async (path: string, query?: GiteaQuery) => (await send('GET', path, query, undefined, mode)).body;
  const write = (method: string) => async (path: string, body?: unknown) => (await send(method, path, undefined, body)).body;
  return Object.freeze<ReturnType<Factory>>({
    get: read('json'), text: read('text'), bytes: read('bytes'),
    post: write('POST'), patch: write('PATCH'), put: write('PUT'), delete: write('DELETE'), page,
    async collection(path, query, { limit = 50, maxItems = 2000, message = `${label} list is longer than OpenChamber reads` } = {}) {
      const items = [];
      for (let index = 1; ; index++) {
        const result = await page(path, query, { page: index, limit });
        items.push(...result.items);
        if (!result.hasMore || !result.items.length) return items;
        if (items.length >= maxItems) throw new GiteaRequestError('provider-error', message);
      }
    },
  });
}
