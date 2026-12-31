import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
  AccountCoreError, acceptObject, fromBase64Url, isReservedKey, jsonValueSchema, logicalKeyComponents,
  parseCutover, RESERVED_KEYS, type JsonValue, type SyncItem,
} from '@openchamber/account-core';
import { z } from 'zod';
import { binding } from '../../native.js';
import { SECRET_NAMESPACES } from '../../sync-secret-names.js';
import { createObjectCodec } from './object-codec.js';
import type { ItemBody } from '../../../contracts/lib/account-sync/contracts.js';
import type { ExportFile, ExportReport, exportAccount as Export, exportArchive as Archive } from '../../../contracts/lib/account-sync/export.js';

type Split = [string, string];
const split = binding<(name: string) => Split | null>('account.tarSplit');
const header = binding<(prefix: string, name: string, size: number, time: number) => string | null>('account.tarHeader');
const memory = z.object({ title: z.string(), body: z.string(), type: z.string().optional() });
const encoder = new TextEncoder();
const pretty = (path: string, value: JsonValue | ExportReport): ExportFile =>
  ({ path, body: encoder.encode(`${JSON.stringify(value, null, 2)}\n`) });
const part = (text: string) => text.replace(/[\\/\0]/g, '_').replace(/^\.+$/, dots => '_'.repeat(dots.length)) || '_';
function filesFor(namespace: string, key: string, { body, contentType, meta }: ItemBody): ExportFile[] {
  const base = [namespace, ...logicalKeyComponents(key).map(part)].join('/');
  if (contentType !== 'application/json') {
    const path = namespace === 'plans' && !/\.[A-Za-z0-9]+$/.test(base) ? `${base}.md` : base;
    const files = [{ path, body }];
    if (Object.keys(meta).length) files.push(pretty(`${path}.meta.json`, meta));
    return files;
  }
  let value;
  try { value = jsonValueSchema.parse(JSON.parse(new TextDecoder().decode(body))); }
  catch { return [{ path: `${base}.bin`, body }]; }
  const json = pretty(`${base}.json`, value);
  const note = namespace === 'memory' && memory.safeParse(value).data;
  return note ? [{ path: `${base}.md`, body: encoder.encode(`# ${note.title}\n\n${note.body}\n`) }, json] : [json];
}

export const exportAccount: typeof Export = async ({ keys, transport, compression, includeSecrets, now = Date.now }) => {
  await keys.refresh();
  const codec = createObjectCodec(keys, compression);
  const files: ExportFile[] = [];
  const report: ExportReport = { exportedAt: now(), keyspace: keys.keyspace, generation: keys.currentGeneration(), complete: true, namespaces: [] };
  for (const { namespace, version, items } of (await transport.overview()).namespaces) {
    if (items === 0) continue;
    if (SECRET_NAMESPACES.has(namespace) && !includeSecrets) {
      report.namespaces.push({ namespace, items: 0, left: 'secrets', rejected: 0 });
      continue;
    }
    const rows: SyncItem[] = [];
    let after: string | null = null;
    do {
      const page = await transport.snapshot(namespace, version, after);
      rows.push(...page.items);
      after = page.nextAfter;
    } while (after);
    const opened = [];
    let rejected = 0;
    for (const { body, blobId, oid } of rows) {
      const bytes = body === undefined ? await transport.downloadBlob(blobId ?? '') : fromBase64Url(body);
      try { opened.push({ oid, ...await codec.open(namespace, oid, bytes) }); }
      catch (error) {
        if (!(error instanceof AccountCoreError)) throw error;
        rejected++;
      }
    }
    const marker = opened.find(row => row.header.k === RESERVED_KEYS.cutover && row.generation === keys.currentGeneration());
    const cutover = marker?.item ? parseCutover(marker.item.body) : null;
    let written = 0;
    for (const { oid, derivedOid, digest, generation, header, item } of opened) {
      if (isReservedKey(header.k)) continue;
      const verdict = acceptObject({ oid, derivedOid, digest, generation, q: header.q },
        { currentGeneration: keys.currentGeneration(), known: null, cutover });
      if (!verdict.accept) rejected++;
      else if (item) { files.push(...filesFor(namespace, header.k, item)); written++; }
    }
    report.namespaces.push({ namespace, items: written, left: null, rejected });
  }
  return { files, report };
};

export const exportArchive: typeof Archive = (files, report, folder) => {
  const seen = new Set<string>();
  const aliases: Record<string, string> = {};
  function place({ path, body }: ExportFile) {
    const name = `${folder}/${path}`;
    let unique = name;
    for (let i = 2; seen.has(unique); i++) unique = `${name}.${i}`;
    let parts = split(unique);
    if (!parts) {
      const hash = createHash('sha256').update(unique).digest('hex').slice(0, 24);
      aliases[`long-names/${hash}`] = path;
      parts = [`${folder}/long-names`, hash];
      unique = `${parts[0]}/${hash}`;
    }
    seen.add(unique);
    return { parts, body };
  }
  const entries = files.map(place);
  const first = [pretty('export.json', report)];
  if (Object.keys(aliases).length) first.push(pretty('long-names.json', aliases));
  const chunks: Uint8Array[] = [];
  for (const { parts, body } of [...first.map(place), ...entries]) {
    const block = header(parts[0], parts[1], body.length, report.exportedAt);
    if (block === null) throw new RangeError('offset is out of bounds');
    chunks.push(encoder.encode(block), body);
    if (body.length % 512) chunks.push(new Uint8Array(512 - body.length % 512));
  }
  chunks.push(new Uint8Array(1024));
  return gzipSync(Buffer.concat(chunks));
};
