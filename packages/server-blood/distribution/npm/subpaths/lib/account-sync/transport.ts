import {
  blobUploadResponseSchema, commitResponseSchema, pullPageSchema, snapshotPageSchema,
  syncErrorSchema, syncOverviewSchema, type CommitRequest,
} from '@openchamber/account-core';
import { SyncTransportError } from './contracts.js';

interface Options {
  baseUrl: string;
  token: () => Promise<string>;
  keyspace?: string;
  fetchImpl?: typeof fetch;
}

const errors = new Map([[401, 'unauthorized'], [403, 'not_enrolled'], [429, 'rate_limited']]);
const get = { method: 'GET' };
const pathOf = (namespace: string) => `/${encodeURIComponent(namespace)}`;

export function createHttpSyncTransport(options: Options) {
  const request = options.fetchImpl ?? fetch;
  async function send(path: string, query: Record<string, string>, init: RequestInit = get) {
    const url = new URL(`/v1/sync${path}`, options.baseUrl);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    if (options.keyspace) url.searchParams.set('keyspace', options.keyspace);
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await options.token()}`);
    let response: Response;
    try {
      response = await request(url, { ...init, headers });
    } catch (error) {
      throw new SyncTransportError('offline', 0, error instanceof Error ? error.message : 'Request failed');
    }
    if (response.ok) return response;
    const { status } = response;
    const body = syncErrorSchema.safeParse(await response.text().then(text => JSON.parse(text)).catch(() => null)).data;
    const retry = Number(response.headers.get('retry-after'));
    const seconds = body?.retryAfter ?? (Number.isFinite(retry) && retry > 0 ? retry : null);
    const code = body?.error ?? errors.get(status) ?? (status >= 500 ? 'server_error' : 'bad_response');
    throw new SyncTransportError(code, status, `Sync request failed with ${status}`, {
      retryAfterMs: seconds === null ? null : seconds * 1000, currentVersion: body?.currentVersion,
    });
  }

  async function read<T>(schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false } }, result: Promise<Response>) {
    const response = await result;
    const decoded = schema.safeParse(await response.json().catch(() => null));
    if (decoded.success) return decoded.data;
    throw new SyncTransportError('bad_response', response.status, 'Unexpected response from the sync service');
  }

  return {
    overview: () => read(syncOverviewSchema, send('', {})),
    pull: (name: string, since: number) => read(pullPageSchema, send(pathOf(name), { since: String(since) })),
    snapshot: (name: string, at: number, after: string | null) => read(snapshotPageSchema,
      send(pathOf(name), { snapshot: '1', at: String(at), ...(after ? { after } : {}) })),
    commit: async (name: string, body: CommitRequest) => read(commitResponseSchema, send(pathOf(name), {}, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })),
    uploadBlob: async (namespace: string, bytes: Uint8Array, sha256: string) => read(blobUploadResponseSchema,
      send('/blobs', { namespace, size: String(bytes.length), sha256 }, {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(bytes),
      })),
    async downloadBlob(id: string) {
      const response = await send(`/blobs${pathOf(id)}`, {});
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
