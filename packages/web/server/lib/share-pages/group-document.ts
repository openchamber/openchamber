import { z } from 'zod';

import type { JsonValue } from './contracts.js';
import { SHARE_MAX_SUMMARY_LENGTH } from './share-input.js';
import type { ShareGroup } from './store.js';

export interface ShareDocumentInput {
  html?: unknown;
  title?: unknown;
  source?: unknown;
}

const documentSourceSchema = z.object({
  format: z.enum(['ui', 'html']),
  text: z.string().min(1),
  summary: z.string().nullish().transform((value) => value || null),
});
const MAX_DOCUMENT_SOURCE_LENGTH = 200_000;

export const readDocumentSource = (raw: ShareDocumentInput['source']) => {
  const parsed = documentSourceSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { format, text, summary } = parsed.data;
  return { format, text: text.slice(0, MAX_DOCUMENT_SOURCE_LENGTH), summary: summary ? summary.slice(0, SHARE_MAX_SUMMARY_LENGTH) : null };
};

export const documentOf = (group: ShareGroup, title: string, html: string): JsonValue => {
  if (!group.documentSource) return { v: 1, title, html };
  const { steps, ...source } = group.documentSource;
  return steps ? { v: 1, title, html, source: { ...source, steps }, steps } : { v: 1, title, html, source };
};

export const authoredSource = (group: ShareGroup, title: string) => {
  if (group.kind === 'message' && group.message) return { format: 'message' as const, text: group.message, summary: null };
  if (group.kind === 'plan' && group.plan) return { format: 'plan' as const, text: title, summary: group.summary, steps: group.plan };
  return null;
};
