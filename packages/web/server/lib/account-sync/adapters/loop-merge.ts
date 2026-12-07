import { jsonEqual, mergeFields } from '@openchamber/account-core';
import { parseDocument } from 'yaml';
import { z } from 'zod';

import type { ItemBody, MergeInput, MergeResult } from '../contracts.js';
import { fileItem } from './support.js';

const frontmatterSchema = z.record(z.string(), z.json());
const markdown = /^(\uFEFF?)---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/;

const parseLoop = (item: ItemBody) => {
  const raw = Buffer.from(item.body).toString('utf8');
  if (!Buffer.from(raw, 'utf8').equals(Buffer.from(item.body))) return null;
  const [, bom, frontmatter, body] = markdown.exec(raw) ?? [];
  if (bom === undefined || frontmatter === undefined || body === undefined) return null;
  const document = parseDocument(frontmatter);
  if (document.errors.length) return null;
  return { bom, document, fields: frontmatterSchema.parse(document.toJS()), body };
};

export const mergeLoop = ({ base, local, remote }: MergeInput): MergeResult => {
  const localWins = local.t > remote.t || (local.t === remote.t && local.device > remote.device);
  const fallback = localWins ? { type: 'take-local' as const } : { type: 'take-remote' as const };
  if (!local.item || !remote.item) return fallback;
  try {
    const left = parseLoop(local.item);
    const right = parseLoop(remote.item);
    const previous = base ? parseLoop(base) : null;
    if (!left || !right || (base && !previous)) return fallback;
    const from = (side: typeof local, value: string) => ({ value: { body: value }, t: side.t, device: side.device });
    const { merged: fields } = mergeFields({
      base: previous?.fields ?? null,
      local: { value: left.fields, t: local.t, device: local.device },
      remote: { value: right.fields, t: remote.t, device: remote.device },
    });
    const { merged } = mergeFields({ base: previous && { body: previous.body }, local: from(local, left.body), remote: from(remote, right.body) });
    if (jsonEqual(left.fields, right.fields) && left.body === right.body) return fallback;
    if (jsonEqual(fields, left.fields) && left.body === merged.body) return { type: 'take-local' };
    if (jsonEqual(fields, right.fields) && right.body === merged.body) return { type: 'take-remote' };
    const preferred = localWins ? left : right;
    for (const name of Object.keys(preferred.fields)) {
      if (!Object.hasOwn(fields, name)) preferred.document.delete(name);
    }
    for (const [name, value] of Object.entries(fields)) {
      if (!jsonEqual(preferred.fields[name], value)) preferred.document.set(name, value);
    }
    const body = z.string().parse(merged.body);
    return { type: 'merged', item: fileItem(Buffer.from(`${preferred.bom}---\n${preferred.document.toString()}---\n${body}`)) };
  } catch {
    return fallback;
  }
};
