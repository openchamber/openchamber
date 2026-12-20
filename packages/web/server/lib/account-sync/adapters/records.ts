import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import { subscribeFilePublication } from '../../shared/file-publication.js';
import type { ApplyOp, ApplyResult, DirtyHint, ItemBody, SyncAdapter } from '../contracts.js';
import { JSON_CONTENT_TYPE, jsonItem } from './support.js';

const revisionKey = randomBytes(32);
const privateRevision = (item: ItemBody) => createHmac('sha256', revisionKey).update(item.body).digest('base64url');
export const jsonObjectSchema = z.record(z.string(), z.json());

export const recordItem = <Value>(value: Value) => {
  const item = jsonItem(z.json().parse(value));
  return { item, revision: privateRevision(item) };
};

type RecordChange<Value> = { result: ApplyResult; next?: Value | null };
export const checkedChange = <Schema extends z.ZodType>(
  op: ApplyOp, current: z.output<Schema> | null, schema: Schema,
): RecordChange<z.output<Schema>> => {
  if ((current === null ? null : recordItem(current).revision) !== op.expectedRevision) {
    return { result: { key: op.key, result: 'changed' } };
  }
  if (op.type === 'delete') return { next: null, result: { key: op.key, result: 'applied', revision: null } };
  try {
    if (op.item.contentType === JSON_CONTENT_TYPE && !Object.keys(op.item.meta).length) {
      const input: unknown = JSON.parse(Buffer.from(op.item.body).toString('utf8'));
      const parsed = schema.safeParse(input);
      if (parsed.success) {
        const { item, revision } = recordItem(parsed.data);
        if (Buffer.from(item.body).equals(op.item.body)) return { next: parsed.data, result: { key: op.key, result: 'applied', revision } };
      }
    }
  } catch {
    return { result: { key: op.key, result: 'rejected', reason: 'Invalid synced item' } };
  }
  return { result: { key: op.key, result: 'rejected', reason: 'Invalid synced item' } };
};

export const watchFiles = (files: readonly string[], markDirty: (hint?: DirtyHint) => void) => {
  const stops = [...new Set(files.map((file) => path.dirname(file)))].map((root) => {
    const children = files.filter((file) => path.dirname(file) === root);
    const fingerprint = async () => (await Promise.all(children.map(async (file) => {
      try {
        const stat = await fs.stat(file);
        return `${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
      } catch {
        return 'unavailable';
      }
    }))).join('\n');
    const watch = createFolderChangeWatch({ root, recursive: false, pollMs: 1000, fingerprint, onChange: () => markDirty() });
    return () => watch.stop();
  });
  stops.push(...files.map((file) => subscribeFilePublication(file, markDirty)));
  return () => { for (const stop of stops) stop(); };
};

export const adapterOptions = (namespace: string, secret = false) => ({
  namespace, schemaVersion: 1, upload: { mode: 'debounce' as const, ms: secret ? 2000 : 5000 },
  keepBase: secret ? 'hash' as const : 'body' as const, compress: !secret, pad: secret,
  available: (): ReturnType<SyncAdapter['available']> => ({ ok: true }),
});

export const listedRecord = <Value>(key: string, scope: string, body: Value) => (
  { key, scope, fingerprint: recordItem(body).revision }
);
