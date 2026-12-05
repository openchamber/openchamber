import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { commitRequestSchema, fromBase64Url, readEnvelopeInfo, toBase64Url, type SyncItem } from '@openchamber/account-core';
import { WebSocketServer, type WebSocket } from 'ws';

export type FakeRow = {
  oid: string;
  version: number;
  deleted: boolean;
  size: number;
  generation: number;
  body: Uint8Array | null;
  blobId: string | null;
  writer: string;
  updatedAt: number;
};

type NamespaceStore = { version: number; floor: number; rows: Map<string, FakeRow>; history: FakeRow[] };

export type FakeSyncServer = Awaited<ReturnType<typeof startFakeSyncServer>>;

const readBody = (request: IncomingMessage): Promise<Buffer> => new Promise((resolve, reject) => {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => resolve(Buffer.concat(chunks)));
  request.on('error', reject);
});

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('base64url');

export const startFakeSyncServer = async (options: { generation?: number; pageItems?: number; incarnation?: string | null } = {}) => {
  const devices = new Map<string, string>();
  const namespaces = new Map<string, NamespaceStore>();
  const blobs = new Map<string, { namespace: string; bytes: Uint8Array; state: 'staged' | 'live' }>();
  const sockets = new Map<WebSocket, string>();
  let generation = options.generation ?? 1;
  let incarnation: string | null = options.incarnation ?? null;
  let pageItems = options.pageItems ?? 500;
  let syncEpoch = 0;
  let commits = 0;
  const requests: string[] = [];

  const namespaceOf = (name: string): NamespaceStore => {
    let store = namespaces.get(name);
    if (!store) {
      store = { version: 0, floor: 0, rows: new Map(), history: [] };
      namespaces.set(name, store);
    }
    return store;
  };

  const send = <Body>(response: ServerResponse, status: number, body: Body) => {
    response.statusCode = status;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(body));
  };

  const wire = (row: FakeRow): SyncItem => ({
    oid: row.oid, version: row.version, deleted: row.deleted, size: row.size, generation: row.generation,
    ...(row.body ? { body: toBase64Url(row.body) } : { blobId: row.blobId ?? '' }),
    writer: row.writer, updatedAt: row.updatedAt,
  });

  const commit = async (device: string, name: string, payload: Buffer, response: ServerResponse) => {
    const parsed = commitRequestSchema.safeParse(JSON.parse(payload.toString('utf8')));
    if (!parsed.success) return send(response, 400, { error: 'bad_envelope' });
    const request = parsed.data;
    const store = namespaceOf(name);
    incarnation ??= request.incarnation;
    if (request.incarnation !== incarnation) return send(response, 409, { error: 'incarnation_changed', incarnation });
    if (request.generation !== generation) return send(response, 409, { error: 'generation_stale', generation });
    if (request.baseVersion !== store.version) return send(response, 409, { error: 'version_conflict', currentVersion: store.version });
    if (new Set(request.items.map((item) => item.oid)).size !== request.items.length) return send(response, 400, { error: 'duplicate_oid' });
    const rows: FakeRow[] = [];
    for (const item of request.items) {
      const blob = item.blobId ? blobs.get(item.blobId) : null;
      if (item.blobId && (!blob || blob.state !== 'staged' || blob.namespace !== name || blob.bytes.length !== item.size)) return send(response, 409, { error: 'blob_not_staged' });
      const bytes = blob ? blob.bytes : fromBase64Url(item.body ?? '');
      try {
        if (readEnvelopeInfo(bytes).generation !== generation || sha256(bytes) !== item.digest) return send(response, 400, { error: 'bad_envelope' });
      } catch {
        return send(response, 400, { error: 'bad_envelope' });
      }
      rows.push({
        oid: item.oid, version: store.version + 1, deleted: item.deleted, size: bytes.length, generation,
        body: blob ? null : bytes, blobId: item.blobId ?? null, writer: device, updatedAt: Date.now(),
      });
    }
    store.version += 1;
    syncEpoch += 1;
    commits += 1;
    for (const row of rows) {
      const previous = store.rows.get(row.oid);
      if (previous) store.history.push(previous);
      store.rows.set(row.oid, row);
      if (row.blobId) {
        const blob = blobs.get(row.blobId);
        if (blob) blob.state = 'live';
      }
    }
    for (const [socket, owner] of sockets) {
      if (owner !== device) socket.send(JSON.stringify({ t: 'sync', namespace: name, version: store.version }));
    }
    return send(response, 200, { version: store.version });
  };

  const pull = (name: string, url: URL, response: ServerResponse) => {
    const store = namespaceOf(name);
    if (url.searchParams.get('snapshot') === '1') {
      const at = Number(url.searchParams.get('at') ?? store.version);
      const after = url.searchParams.get('after');
      const rows = [...store.rows.values()].filter((row) => row.version <= at && (!after || row.oid > after)).sort((left, right) => (left.oid < right.oid ? -1 : 1));
      const page = rows.slice(0, pageItems);
      return send(response, 200, { at, items: page.map(wire), nextAfter: rows.length > page.length ? page.at(-1)?.oid ?? null : null });
    }
    const since = Number(url.searchParams.get('since') ?? 0);
    if (since > store.version) return send(response, 400, { error: 'invalid_request' });
    if (since < store.floor) return send(response, 410, { error: 'cursor_expired' });
    const rows = [...store.rows.values()].filter((row) => row.version > since).sort((left, right) => left.version - right.version || (left.oid < right.oid ? -1 : 1));
    const page: FakeRow[] = [];
    for (const row of rows) {
      if (page.length >= pageItems && row.version !== page.at(-1)?.version) break;
      page.push(row);
    }
    const through = page.length > 0 && page.length < rows.length ? page.at(-1)?.version ?? store.version : store.version;
    return send(response, 200, { version: store.version, through, floor: store.floor, items: page.map(wire) });
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    requests.push(`${request.method} ${url.pathname}`);
    const token = (request.headers.authorization ?? '').replace(/^Bearer /, '');
    const device = devices.get(token);
    if (!device) return send(response, 401, { error: 'not_enrolled' });
    const payload = await readBody(request);
    if (url.pathname === '/v1/sync' && request.method === 'GET') {
      return send(response, 200, {
        syncEpoch, generation, quota: { used: 0, limit: 100_000_000 },
        namespaces: [...namespaces].map(([namespace, store]) => ({ namespace, version: store.version, bytes: 0, items: store.rows.size })),
      });
    }
    if (url.pathname === '/v1/sync/blobs' && request.method === 'POST') {
      const name = url.searchParams.get('namespace') ?? '';
      if (Number(url.searchParams.get('size')) !== payload.length || url.searchParams.get('sha256') !== sha256(payload)) return send(response, 400, { error: 'bad_envelope' });
      const blobId = randomBytes(18).toString('base64url');
      blobs.set(blobId, { namespace: name, bytes: new Uint8Array(payload), state: 'staged' });
      return send(response, 200, { blobId });
    }
    const blobMatch = /^\/v1\/sync\/blobs\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (blobMatch && request.method === 'GET') {
      const blob = blobs.get(blobMatch[1] ?? '');
      if (!blob) return send(response, 404, { error: 'unknown_namespace' });
      response.setHeader('content-type', 'application/octet-stream');
      return response.end(Buffer.from(blob.bytes));
    }
    const namespaceMatch = /^\/v1\/sync\/([a-z][a-z0-9-]{1,40})$/.exec(url.pathname);
    if (namespaceMatch) {
      const name = namespaceMatch[1] ?? '';
      if (request.method === 'GET') return pull(name, url, response);
      if (request.method === 'PUT') return commit(device, name, payload, response);
    }
    return send(response, 404, { error: 'unknown_namespace' });
  });

  const channel = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const offered = String(request.headers['sec-websocket-protocol'] ?? '').split(',').map((entry) => entry.trim());
    const token = (request.headers.authorization ?? '').replace(/^Bearer /, '') || (offered.find((entry) => entry.startsWith('token.'))?.slice('token.'.length) ?? '');
    const device = devices.get(token);
    if (!device || !request.url?.startsWith('/v1/account/channel')) {
      socket.destroy();
      return;
    }
    channel.handleUpgrade(request, socket, head, (client) => {
      sockets.set(client, device);
      client.on('close', () => sockets.delete(client));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // SAFETY: a server listening on a TCP port reports an AddressInfo, never a pipe path or null.
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    addDevice(deviceId: string): string {
      const token = randomBytes(24).toString('base64url');
      devices.set(token, deviceId);
      return token;
    },
    rows: (name: string) => [...namespaceOf(name).rows.values()],
    history: (name: string) => namespaceOf(name).history,
    storedBytes: (): Uint8Array[] => [
      ...[...namespaces.values()].flatMap((store) => [...store.rows.values(), ...store.history]).flatMap((row) => (row.body ? [row.body] : [])),
      ...[...blobs.values()].map((blob) => blob.bytes),
    ],
    blobBytes: (blobId: string) => blobs.get(blobId)?.bytes ?? null,
    serve(name: string, row: FakeRow) {
      const store = namespaceOf(name);
      store.version += 1;
      store.rows.set(row.oid, { ...row, version: store.version });
    },
    setFloor(name: string, floor: number) {
      namespaceOf(name).floor = floor;
    },
    dropRow(name: string, oid: string) {
      namespaceOf(name).rows.delete(oid);
    },
    setIncarnation(next: string) {
      incarnation = next;
    },
    setGeneration(next: number) {
      generation = next;
    },
    setPageItems(next: number) {
      pageItems = next;
    },
    commits: () => commits,
    requests,
    async close() {
      for (const socket of sockets.keys()) socket.terminate();
      channel.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
};
