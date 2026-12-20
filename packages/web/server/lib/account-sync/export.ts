import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import {
  AccountCoreError,
  acceptObject,
  fromBase64Url,
  isReservedKey,
  logicalKeyComponents,
  parseCutover,
  RESERVED_KEYS,
  type Compression,
  type CutoverManifest,
  type JsonObject,
  type JsonValue,
  jsonValueSchema,
  type SyncItem,
} from '@openchamber/account-core';
import { z } from 'zod';

import type { KeyAccess, SyncTransport } from './contracts.js';
import { SECRET_NAMESPACES } from './engine.js';
import { createObjectCodec } from './object-codec.js';

export type ExportFile = { path: string; body: Uint8Array };
export type ExportReport = {
  exportedAt: number;
  keyspace: string;
  generation: number;
  complete: boolean;
  namespaces: { namespace: string; items: number; left: 'secrets' | null; rejected: number }[];
};

const JSON_TYPE = 'application/json';
const encoder = new TextEncoder();
const memorySchema = z.object({ title: z.string(), body: z.string(), type: z.string().optional() }).passthrough();

const safeComponent = (component: string) => {
  const cleaned = component.replace(/[\\/\0]/g, '_').replace(/^\.+$/, (dots) => '_'.repeat(dots.length));
  return cleaned || '_';
};

const pathOf = (namespace: string, key: string) => [namespace, ...logicalKeyComponents(key).map(safeComponent)].join('/');

const pretty = (value: JsonValue | ExportReport) => encoder.encode(`${JSON.stringify(value, null, 2)}\n`);

const filesFor = (namespace: string, key: string, item: { body: Uint8Array; contentType: string; meta: JsonObject }): ExportFile[] => {
  const base = pathOf(namespace, key);
  if (item.contentType === JSON_TYPE) {
    let value: JsonValue;
    try {
      value = jsonValueSchema.parse(JSON.parse(new TextDecoder().decode(item.body)));
    } catch {
      return [{ path: `${base}.bin`, body: item.body }];
    }
    const memory = namespace === 'memory' ? memorySchema.safeParse(value) : null;
    if (memory?.success) {
      return [{ path: `${base}.md`, body: encoder.encode(`# ${memory.data.title}\n\n${memory.data.body}\n`) }, { path: `${base}.json`, body: pretty(value) }];
    }
    return [{ path: `${base}.json`, body: pretty(value) }];
  }
  const path = namespace === 'plans' && !/\.[A-Za-z0-9]+$/.test(base) ? `${base}.md` : base;
  const files: ExportFile[] = [{ path, body: item.body }];
  if (Object.keys(item.meta).length > 0) files.push({ path: `${path}.meta.json`, body: pretty(item.meta) });
  return files;
};

export const exportAccount = async ({ keys, transport, compression, includeSecrets, now = Date.now }: {
  keys: KeyAccess;
  transport: SyncTransport;
  compression: Compression;
  includeSecrets: boolean;
  now?: () => number;
}): Promise<{ files: ExportFile[]; report: ExportReport }> => {
  await keys.refresh();
  const codec = createObjectCodec(keys, compression);
  const files: ExportFile[] = [];
  const report: ExportReport = { exportedAt: now(), keyspace: keys.keyspace, generation: keys.currentGeneration(), complete: true, namespaces: [] };
  const overview = await transport.overview();
  for (const { namespace, version, items } of overview.namespaces) {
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
    const opened: { row: SyncItem; result: Awaited<ReturnType<typeof codec.open>> }[] = [];
    let rejected = 0;
    for (const row of rows) {
      const envelope = row.body !== undefined ? fromBase64Url(row.body) : await transport.downloadBlob(row.blobId ?? '');
      try {
        opened.push({ row, result: await codec.open(namespace, row.oid, envelope) });
      } catch (error) {
        if (!(error instanceof AccountCoreError)) throw error;
        rejected += 1;
      }
    }
    const cutoverEntry = opened.find(({ result }) => result.header.k === RESERVED_KEYS.cutover && result.generation === keys.currentGeneration());
    const cutover: CutoverManifest | null = cutoverEntry?.result.item ? parseCutover(cutoverEntry.result.item.body) : null;
    let written = 0;
    for (const { row, result } of opened) {
      if (isReservedKey(result.header.k)) continue;
      const verdict = acceptObject(
        { oid: row.oid, derivedOid: result.derivedOid, q: result.header.q, digest: result.digest, generation: result.generation },
        { currentGeneration: keys.currentGeneration(), known: null, cutover },
      );
      if (!verdict.accept) {
        rejected += 1;
        continue;
      }
      if (!result.item) continue;
      files.push(...filesFor(namespace, result.header.k, result.item));
      written += 1;
    }
    report.namespaces.push({ namespace, items: written, left: null, rejected });
  }
  return { files, report };
};

const writeOctal = (header: Uint8Array, offset: number, length: number, value: number) => {
  header.set(encoder.encode(value.toString(8).padStart(length - 1, '0')), offset);
};

const splitTarName = (name: string): { prefix: string; base: string } | null => {
  if (encoder.encode(name).length <= 100) return { prefix: '', base: name };
  for (let cut = name.lastIndexOf('/'); cut > 0; cut = name.lastIndexOf('/', cut - 1)) {
    const prefix = name.slice(0, cut);
    const base = name.slice(cut + 1);
    if (encoder.encode(prefix).length <= 155 && encoder.encode(base).length <= 100) return { prefix, base };
  }
  return null;
};

const tarHeader = ({ prefix, base }: { prefix: string; base: string }, size: number, mtime: number): Uint8Array => {
  const header = new Uint8Array(512);
  header.set(encoder.encode(base), 0);
  writeOctal(header, 100, 8, 0o600);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, Math.floor(mtime / 1000));
  header.fill(0x20, 148, 156);
  header[156] = 0x30;
  header.set(encoder.encode('ustar\u000000'), 257);
  header.set(encoder.encode(prefix), 345);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.set(encoder.encode(`${checksum.toString(8).padStart(6, '0')}\u0000 `), 148);
  return header;
};

export const exportArchive = (files: ExportFile[], report: ExportReport, folder: string): Uint8Array => {
  const chunks: Uint8Array[] = [];
  const seen = new Set<string>();
  const renamed: Record<string, string> = {};
  const place = (path: string) => {
    let name = `${folder}/${path}`;
    for (let index = 2; seen.has(name); index++) name = `${folder}/${path}.${index}`;
    let split = splitTarName(name);
    if (!split) {
      const short = `long-names/${createHash('sha256').update(name).digest('hex').slice(0, 24)}`;
      renamed[short] = path;
      name = `${folder}/${short}`;
      split = { prefix: `${folder}/long-names`, base: name.slice(name.lastIndexOf('/') + 1) };
    }
    seen.add(name);
    return split;
  };
  const placed = files.map((entry) => ({ entry, split: place(entry.path) }));
  const head = [{ path: 'export.json', body: pretty(report) }];
  if (Object.keys(renamed).length > 0) head.push({ path: 'long-names.json', body: pretty(renamed) });
  const entries = [...head.map((entry) => ({ entry, split: place(entry.path) })), ...placed];
  for (const { entry, split } of entries) {
    chunks.push(tarHeader(split, entry.body.length, report.exportedAt), entry.body);
    const padding = (512 - (entry.body.length % 512)) % 512;
    if (padding) chunks.push(new Uint8Array(padding));
  }
  chunks.push(new Uint8Array(1024));
  return gzipSync(Buffer.concat(chunks));
};
