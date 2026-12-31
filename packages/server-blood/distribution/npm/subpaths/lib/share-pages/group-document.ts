import { z } from 'zod';
import { binding } from '../../native.js';
import { SHARE_MAX_SUMMARY_LENGTH } from './share-input.js';
import type * as Document from '../../../contracts/lib/share-pages/group-document.js';

const source = z.object({
  format: z.enum(['ui', 'html']),
  text: z.string().min(1).transform(text => text.slice(0, 200000)),
  summary: z.string().nullish().transform(value => value?.slice(0, SHARE_MAX_SUMMARY_LENGTH) || null),
});
export const readDocumentSource: typeof Document.readDocumentSource = input => source.safeParse(input).data ?? null;
export const authoredSource = binding<typeof Document.authoredSource>('account.shareSource');
export const documentOf: typeof Document.documentOf = (group, title, html): ReturnType<typeof Document.documentOf> => {
  if (!group.documentSource) return { v: 1, title, html };
  const { steps, ...fields } = group.documentSource;
  if (!steps) return { v: 1, title, html, source: fields };
  return { v: 1, title, html, source: { ...fields, steps }, steps };
};
