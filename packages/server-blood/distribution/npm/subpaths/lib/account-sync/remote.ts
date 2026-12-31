import { acceptObject, AccountCoreError, fromBase64Url, parseCutover, RESERVED_KEYS, type SyncItem } from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../native.js';
import { SyncTransportError } from './contracts.js';
import type * as Remote from '../../../contracts/lib/account-sync/remote.js';
import type { SyncTransport } from '../../../contracts/lib/account-sync/contracts.js';
import type { ObjectCodec } from '../../../contracts/lib/account-sync/object-codec.js';
import type { RemoteRecord } from '../../../contracts/lib/account-sync/state-store.js';

export const RETIREMENT_META = 'retired';
export const highestSeen = binding<typeof Remote.highestSeen>('account.highestSeen');
export const isRetirement = binding<typeof Remote.isRetirement>('account.retirement');
type Opened = Awaited<ReturnType<ObjectCodec['open']>>;
const latest = binding<(rows: SyncItem[]) => Map<string, SyncItem>>('account.latestRows');
const record = binding<(row: SyncItem, opened: Opened) => RemoteRecord>('account.remoteRecord');
const marker = z.object({ retired: z.boolean() });
async function pages(transport: SyncTransport, name: string, cursor: number) {
  const rows: SyncItem[] = [];
  let snapshot: Set<string> | null = null;
  for (;;) {
    try {
      const { items, through, version } = await transport.pull(name, cursor);
      rows.push(...items);
      if (through <= cursor && through < version) throw new SyncTransportError('bad_response', 200, 'Pull page did not advance');
      cursor = through;
      if (cursor >= version) return { rows, cursor, snapshot };
    } catch (error) {
      if (snapshot || !(error instanceof SyncTransportError) || error.code !== 'cursor_expired') throw error;
      rows.length = 0;
      const overview = await transport.overview();
      cursor = overview.namespaces.find(entry => entry.namespace === name)?.version ?? 0;
      let after: string | null = null;
      do {
        const page = await transport.snapshot(name, cursor, after);
        rows.push(...page.items);
        after = page.nextAfter;
      } while (after);
      snapshot = new Set(rows.map(row => row.oid));
    }
  }
}
export const pullRemote: typeof Remote.pullRemote = async (transport, codec, name, state, generation, replay) => {
  const { rows, cursor, snapshot } = await pages(transport, name, replay ? 0 : state.cursor);
  const byId = latest(rows);
  const known = new Map(Object.entries(state.items).map(([key, value]) => [key, highestSeen(value)]));
  const output: Remote.PullOutcome = { objects: new Map(), cursor, rejected: [], snapshotOids: snapshot, retired: null };
  const opened: { row: SyncItem; envelope: Uint8Array; result: Opened }[] = [];
  for (const row of byId.values()) {
    const envelope = row.body === undefined ? await transport.downloadBlob(row.blobId ?? '') : fromBase64Url(row.body);
    try { opened.push({ row, envelope, result: await codec.open(name, row.oid, envelope) }); }
    catch (error) {
      if (!(error instanceof AccountCoreError)) throw error;
      output.rejected.push({ oid: row.oid, reason: 'bad-ciphertext' });
    }
  }
  let cutover = state.cutover;
  const manifest = opened.find(entry => entry.result.header.k === RESERVED_KEYS.cutover)?.result;
  if (manifest?.item && manifest.generation === generation()) {
    const parsed = parseCutover(manifest.item.body);
    if (parsed.generation === generation()) cutover = { generation: parsed.generation, objects: parsed.objects };
  }
  for (const { row, envelope, result } of opened) {
    const { header, item, derivedOid, digest } = result;
    const key = header.k;
    const prior = known.get(key);
    const verdict = acceptObject({ oid: row.oid, derivedOid, q: header.q, digest, generation: result.generation }, {
      currentGeneration: generation(), known: prior ? { q: prior.q, digest: prior.digest } : null,
      cutover: cutover ? { v: 1, ...cutover } : null,
    });
    if (!verdict.accept) { output.rejected.push({ oid: row.oid, reason: verdict.reason }); continue; }
    if (verdict.seen && !replay?.(key)) continue;
    const version = record(row, result);
    if (key === RESERVED_KEYS.state && item) {
      const value = marker.safeParse(JSON.parse(Buffer.from(item.body).toString()));
      if (value.success) output.retired = value.data.retired;
    }
    output.objects.set(key, { key, oid: row.oid, envelope, item, record: version, schemaVersion: header.s,
      fromPending: false, retirement: isRetirement(header) });
  }
  state.cutover = cutover;
  return output;
};
