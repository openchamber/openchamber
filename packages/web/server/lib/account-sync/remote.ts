import { AccountCoreError, acceptObject, fromBase64Url, isReservedKey, parseCutover, RESERVED_KEYS, type JsonObject, type RejectReason, type SyncItem } from '@openchamber/account-core';
import { z } from 'zod';

import { SyncTransportError, type ItemBody, type SyncTransport } from './contracts.js';
import type { ObjectCodec } from './object-codec.js';
import type { NamespaceState, RemoteRecord } from './state-store.js';

export type RemoteObject = {
  key: string;
  oid: string;
  envelope: Uint8Array;
  item: ItemBody | null;
  record: RemoteRecord;
  schemaVersion: number;
  fromPending: boolean;
  retirement: boolean;
};

export type PullOutcome = {
  objects: Map<string, RemoteObject>;
  cursor: number;
  rejected: { oid: string; reason: RejectReason | 'bad-ciphertext' }[];
  snapshotOids: Set<string> | null;
  retired: boolean | null;
};

const engineStateSchema = z.object({ retired: z.boolean() });

export const highestSeen = (item: { remote: RemoteRecord | null; pendingRemote: RemoteRecord | null }): RemoteRecord | null => {
  if (!item.pendingRemote) return item.remote;
  if (!item.remote) return item.pendingRemote;
  return item.pendingRemote.q > item.remote.q ? item.pendingRemote : item.remote;
};

const fetchEnvelope = async (transport: SyncTransport, item: SyncItem): Promise<Uint8Array> =>
  item.body !== undefined ? fromBase64Url(item.body) : transport.downloadBlob(item.blobId ?? '');

const collectPages = async (transport: SyncTransport, namespace: string, since: number, fallback = true): Promise<{ items: SyncItem[]; cursor: number; snapshot: Set<string> | null }> => {
  try {
    const items: SyncItem[] = [];
    let cursor = since;
    for (;;) {
      const page = await transport.pull(namespace, cursor);
      items.push(...page.items);
      if (page.through <= cursor && page.through < page.version) throw new SyncTransportError('bad_response', 200, 'Pull page did not advance');
      cursor = page.through;
      if (cursor >= page.version) return { items, cursor, snapshot: null };
    }
  } catch (error) {
    if (!fallback || !(error instanceof SyncTransportError) || error.code !== 'cursor_expired') throw error;
  }
  const overview = await transport.overview();
  const at = overview.namespaces.find((entry) => entry.namespace === namespace)?.version ?? 0;
  const items: SyncItem[] = [];
  let after: string | null = null;
  do {
    const page = await transport.snapshot(namespace, at, after);
    items.push(...page.items);
    after = page.nextAfter;
  } while (after);
  const snapshot = new Set(items.map((item) => item.oid));
  const rest = await collectPages(transport, namespace, at, false);
  return { items: [...items, ...rest.items], cursor: rest.cursor, snapshot };
};

export const pullRemote = async (
  transport: SyncTransport,
  codec: ObjectCodec,
  namespace: string,
  state: NamespaceState,
  currentGeneration: () => number,
  replay?: (key: string) => boolean,
): Promise<PullOutcome> => {
  const pages = await collectPages(transport, namespace, replay ? 0 : state.cursor);
  const byOid = new Map<string, SyncItem>();
  for (const item of pages.items) {
    const existing = byOid.get(item.oid);
    if (!existing || existing.version < item.version) byOid.set(item.oid, item);
  }
  const knownByKey = new Map(Object.entries(state.items).map(([key, entry]) => [key, highestSeen(entry)]));
  const outcome: PullOutcome = { objects: new Map(), cursor: pages.cursor, rejected: [], snapshotOids: pages.snapshot, retired: null };
  const opened: { item: SyncItem; envelope: Uint8Array; result: Awaited<ReturnType<ObjectCodec['open']>> }[] = [];
  for (const item of byOid.values()) {
    const envelope = await fetchEnvelope(transport, item);
    try {
      opened.push({ item, envelope, result: await codec.open(namespace, item.oid, envelope) });
    } catch (error) {
      if (!(error instanceof AccountCoreError)) throw error;
      outcome.rejected.push({ oid: item.oid, reason: 'bad-ciphertext' });
    }
  }
  const cutoverEntry = opened.find((entry) => entry.result.header.k === RESERVED_KEYS.cutover);
  let cutover = state.cutover;
  if (cutoverEntry?.result.item && cutoverEntry.result.generation === currentGeneration()) {
    const manifest = parseCutover(cutoverEntry.result.item.body);
    if (manifest.generation === currentGeneration()) cutover = { generation: manifest.generation, objects: manifest.objects };
  }
  for (const { item, envelope, result } of opened) {
    const known = knownByKey.get(result.header.k) ?? null;
    const verdict = acceptObject(
      { oid: item.oid, derivedOid: result.derivedOid, q: result.header.q, digest: result.digest, generation: result.generation },
      { currentGeneration: currentGeneration(), known: known ? { q: known.q, digest: known.digest } : null, cutover: cutover ? { v: 1, ...cutover } : null },
    );
    if (!verdict.accept) {
      outcome.rejected.push({ oid: item.oid, reason: verdict.reason });
      continue;
    }
    if (verdict.seen && !replay?.(result.header.k)) continue;
    const record: RemoteRecord = {
      version: item.version, q: result.header.q, digest: result.digest, deleted: result.header.del, t: result.header.t, device: result.header.d,
      generation: result.generation,
    };
    if (result.header.k === RESERVED_KEYS.state && result.item) {
      const parsed = engineStateSchema.safeParse(JSON.parse(Buffer.from(result.item.body).toString('utf8')));
      if (parsed.success) outcome.retired = parsed.data.retired;
    }
    outcome.objects.set(result.header.k, {
      key: result.header.k, oid: item.oid, envelope, item: result.item, record, schemaVersion: result.header.s, fromPending: false,
      retirement: isRetirement(result.header),
    });
  }
  state.cutover = cutover;
  return outcome;
};

export const isEngineKey = isReservedKey;

export const RETIREMENT_META = 'retired';

export const isRetirement = (header: { del: boolean; m: JsonObject }) => header.del && header.m[RETIREMENT_META] === true;
