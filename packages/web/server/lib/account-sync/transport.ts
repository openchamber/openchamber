import {
  blobUploadResponseSchema,
  commitResponseSchema,
  pullPageSchema,
  snapshotPageSchema,
  syncErrorSchema,
  syncOverviewSchema,
  type CommitRequest,
} from '@openchamber/account-core';
import type { z } from 'zod';

import { SyncTransportError, type SyncTransport, type SyncTransportErrorCode } from './contracts.js';

export type HttpSyncTransportOptions = {
  baseUrl: string;
  token: () => Promise<string>;
  keyspace?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
};

const statusCode = (status: number): SyncTransportErrorCode => {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'not_enrolled';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  return 'bad_response';
};

export const createHttpSyncTransport = (options: HttpSyncTransportOptions): SyncTransport => {
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = (route: string, query = new URLSearchParams()) => {
    const target = new URL(route, options.baseUrl);
    for (const [key, value] of query) target.searchParams.set(key, value);
    if (options.keyspace) target.searchParams.set('keyspace', options.keyspace);
    return target;
  };

  const send = async (target: URL, init: RequestInit): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await options.token()}`);
    let response: Response;
    try {
      response = await fetchImpl(target, { ...init, headers });
    } catch (error) {
      throw new SyncTransportError('offline', 0, error instanceof Error ? error.message : 'Request failed');
    }
    if (response.ok) return response;
    const text = await response.text().catch(() => '');
    let parsed: z.infer<typeof syncErrorSchema> | null = null;
    try {
      const result = syncErrorSchema.safeParse(JSON.parse(text));
      parsed = result.success ? result.data : null;
    } catch {
      parsed = null;
    }
    const retryHeader = Number(response.headers.get('retry-after'));
    const retryAfterMs = parsed?.retryAfter !== undefined ? parsed.retryAfter * 1000 : Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader * 1000 : null;
    throw new SyncTransportError(parsed?.error ?? statusCode(response.status), response.status, `Sync request failed with ${response.status}`, {
      retryAfterMs, currentVersion: parsed?.currentVersion ?? null,
    });
  };

  const json = async <Schema extends z.ZodType>(response: Response, schema: Schema): Promise<z.output<Schema>> => {
    const result = schema.safeParse(await response.json().catch(() => null));
    if (!result.success) throw new SyncTransportError('bad_response', response.status, 'Unexpected response from the sync service');
    return result.data;
  };

  return {
    overview: async () => json(await send(url('/v1/sync'), { method: 'GET' }), syncOverviewSchema),
    pull: async (namespace, since) =>
      json(await send(url(`/v1/sync/${encodeURIComponent(namespace)}`, new URLSearchParams({ since: String(since) })), { method: 'GET' }), pullPageSchema),
    snapshot: async (namespace, at, after) => {
      const query = new URLSearchParams({ snapshot: '1', at: String(at) });
      if (after) query.set('after', after);
      return json(await send(url(`/v1/sync/${encodeURIComponent(namespace)}`, query), { method: 'GET' }), snapshotPageSchema);
    },
    commit: async (namespace, request: CommitRequest) => json(await send(url(`/v1/sync/${encodeURIComponent(namespace)}`), {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
    }), commitResponseSchema),
    uploadBlob: async (namespace, bytes, sha256) => json(await send(url('/v1/sync/blobs', new URLSearchParams({ namespace, size: String(bytes.length), sha256 })), {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(bytes),
    }), blobUploadResponseSchema),
    downloadBlob: async (blobId) => new Uint8Array(await (await send(url(`/v1/sync/blobs/${encodeURIComponent(blobId)}`), { method: 'GET' })).arrayBuffer()),
  };
};
