import { jsonEqual, mergeFields } from '@openchamber/account-core';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { fileItem } from './support.js';
import type { ItemBody, MergeInput, MergeResult } from '../../../../contracts/lib/account-sync/contracts.js';

const schema = z.record(z.string(), z.json());
function parse(item: ItemBody) {
  const bytes = Buffer.from(item.body);
  const text = bytes.toString();
  if (!Buffer.from(text).equals(bytes)) return null;
  const match = /^(\uFEFF?)---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!match) return null;
  const [, bom, source = '', body = ''] = match;
  const document = parseDocument(source);
  if (document.errors.length) return null;
  return { bom, document, fields: schema.parse(document.toJS()), body };
}
export function mergeLoop({ base, local, remote }: MergeInput): MergeResult {
  const first = local.t > remote.t || (local.t === remote.t && local.device > remote.device);
  const fallback: MergeResult = { type: first ? 'take-local' : 'take-remote' };
  if (!local.item || !remote.item) return fallback;
  try {
    const left = parse(local.item);
    const right = parse(remote.item);
    const prior = base && parse(base);
    if (!left || !right || (base && !prior)) return fallback;
    const merge = (previous: typeof left.fields | null, a: typeof left.fields, b: typeof left.fields) =>
      mergeFields({
        base: previous,
        local: { value: a, t: local.t, device: local.device },
        remote: { value: b, t: remote.t, device: remote.device },
      }).merged;
    const fields = merge(prior?.fields ?? null, left.fields, right.fields);
    const { body } = merge(prior && { body: prior.body }, { body: left.body }, { body: right.body });
    if (jsonEqual(left.fields, right.fields) && left.body === right.body) return fallback;
    if (jsonEqual(fields, left.fields) && left.body === body) return { type: 'take-local' };
    if (jsonEqual(fields, right.fields) && right.body === body) return { type: 'take-remote' };
    const preferred = first ? left : right;
    const { document, bom } = preferred;
    for (const key of Object.keys(preferred.fields)) if (!Object.hasOwn(fields, key)) document.delete(key);
    for (const [key, value] of Object.entries(fields)) if (!jsonEqual(preferred.fields[key], value)) document.set(key, value);
    return { type: 'merged', item: fileItem(Buffer.from(`${bom}---\n${document.toString()}---\n${z.string().parse(body)}`)) };
  } catch { return fallback; }
}
