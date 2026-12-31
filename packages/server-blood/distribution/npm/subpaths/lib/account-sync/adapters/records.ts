import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { binding } from '../../../native.js';
import { createFolderChangeWatch } from '../../fs/folder-change-watch.js';
import { subscribeFilePublication } from '../../shared/file-publication.js';
import { jsonItem } from './support.js';
import type * as Records from '../../../../contracts/lib/account-sync/adapters/records.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';

const key = randomBytes(32);
export const jsonObjectSchema = z.record(z.string(), z.json());
export const recordItem: typeof Records.recordItem = value => {
  const item = jsonItem(z.json().parse(value));
  return { item, revision: createHmac('sha256', key).update(item.body).digest('base64url') };
};
const check = binding<<T>(op: ApplyOp, revision: string | null, parse: (item: ItemBody) => { value: T; revision: string } | null) =>
  { result: ApplyResult; next?: T | null }>('account.recordChange');
export const checkedChange: typeof Records.checkedChange = (op, current, schema) =>
  check(op, current === null ? null : recordItem(current).revision, item => {
    try {
      const value = schema.parse(JSON.parse(Buffer.from(item.body).toString()));
      const encoded = recordItem(value);
      return Buffer.from(encoded.item.body).equals(item.body) ? { value, revision: encoded.revision } : null;
    } catch { return null; }
  });
export const watchFiles: typeof Records.watchFiles = (files, markDirty) => {
  const directories = new Set(files.map(file => path.dirname(file)));
  const stops = Array.from(directories, root => {
    const children = files.filter(file => path.dirname(file) === root);
    async function fingerprint() {
      return (await Promise.all(children.map(async file => {
        try {
          const stat = await fs.stat(file);
          return `${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
        } catch { return 'unavailable'; }
      }))).join('\n');
    }
    const watcher = createFolderChangeWatch({ root, recursive: false, pollMs: 1000, fingerprint, onChange: () => markDirty() });
    return () => watcher.stop();
  });
  for (const file of files) stops.push(subscribeFilePublication(file, markDirty));
  return () => { for (const stop of stops) stop(); };
};
const options = binding<(namespace: string, secret: boolean, available: () => { ok: true }) =>
  ReturnType<typeof Records.adapterOptions>>('account.recordOptions');
export const adapterOptions: typeof Records.adapterOptions = (namespace, secret = false) => options(namespace, secret, () => ({ ok: true }));
export const listedRecord: typeof Records.listedRecord = (key, scope, value) => ({ key, scope, fingerprint: recordItem(value).revision });
