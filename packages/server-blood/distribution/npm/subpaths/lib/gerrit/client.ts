import { binding } from '../../native.js';
import { classify, forgeFetch } from '../../forge-fetch.js';
import type { GerritFailure, GerritClientOptions } from '../../../contracts/lib/gerrit/client.js';
export type * from '../../../contracts/lib/gerrit/client.js';
type Factory = typeof import('../../../contracts/lib/gerrit/client.js').createGerritClient;
const paginate = binding<(items: unknown, limit: number, changes: boolean) =>
  Awaited<ReturnType<ReturnType<Factory>['page']>> | null>('forges.page');

export class GerritRequestError extends Error {
  declare status?: number;
  constructor(public kind: GerritFailure, message: string, status: number | null = null) {
    super(message);
    this.name = 'GerritRequestError';
    if (status !== null) this.status = status;
  }
}
export function classifyGerritFailure(error: unknown): GerritFailure {
  return error instanceof GerritRequestError ? error.kind : classify(error);
}
export function createGerritClient({ origin, login, password, fetch, timeoutMs, delay }: GerritClientOptions): ReturnType<Factory> {
  const auth = typeof login === 'string' && login && typeof password === 'string' && password
    ? `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}` : null;
  const send = forgeFetch(GerritRequestError, true, origin, 'Gerrit', !!auth, auth, fetch, timeoutMs, delay);
  return Object.freeze<ReturnType<Factory>>({
    get: async (path, query) => (await send('GET', path, query)).body,
    async base64(path, query) {
      const { body } = await send('GET', path, query, undefined, 'text');
      if (typeof body !== 'string') throw new GerritRequestError('provider-error', 'Gerrit returned an invalid text answer');
      return Buffer.from(body.replace(/\s+/g, ''), 'base64');
    },
    post: async (path, body) => (await send('POST', path, undefined, body ?? {})).body,
    put: async (path, body) => (await send('PUT', path, undefined, body ?? {})).body,
    delete: async path => (await send('DELETE', path)).body,
    async page(path, query, { start = 0, limit = 25, changes = true } = {}) {
      const { body } = await send('GET', path, { ...query, n: limit, S: start || undefined });
      const result = paginate(body, limit, changes);
      if (!result) throw new GerritRequestError('provider-error', 'Gerrit returned an invalid list');
      return result;
    },
  });
}
