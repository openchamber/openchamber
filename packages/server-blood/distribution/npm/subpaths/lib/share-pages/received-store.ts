import { z } from 'zod';
import { pageFiles } from '../../page-files.js';
import { documentSourceSchema, planStepSchema } from './store.js';
import type * as Store from '../../../contracts/lib/share-pages/received-store.js';

const text = z.string();
const required = text.min(1);
const time = z.number();
const document = z.object({
  v: z.literal(1), title: text.catch(''), html: text,
  source: documentSourceSchema.extend({
    text: text.transform(value => value.slice(0, 200000)),
    summary: text.nullish().transform(value => value?.slice(0, 500) || null),
    steps: planStepSchema.array().max(60).optional(),
  }).nullish().catch(null),
});
const schema = z.object({
  version: z.literal(1), id: text.regex(/^r[pa]_[0-9a-f]{32}$/), base: required, shareId: required, host: required, linkKey: text,
  secrets: z.object({ auth: required, enc: required }).nullable(), createdAt: time, archivedAt: time.nullish(), updatedAt: time,
  status: z.enum(['open', 'locked', 'answered', 'expired', 'cancelled', 'missing']), kind: text.nullable(), wantsAnswer: z.boolean(),
  expiresAt: time.nullable(), attemptsLeft: time.nullable(), title: text.nullable(), source: documentSourceSchema.nullable(),
  answer: z.object({ summary: text, data: z.unknown(), submittedAt: time }).nullable(), via: z.enum(['link', 'account']).optional(),
  account: z.object({
    ownAccountId: required, deviceId: required, fromAccountId: required, senderLabel: text,
    contact: z.enum(['confirmed', 'unconfirmed', 'keys-changed']), pageKey: required, context: required, manifest: required,
  }).nullish(),
});
export const readReceivedDocument: typeof Store.readReceivedDocument = value => {
  const { title, html, source } = document.parse(value);
  return { title: title.trim() || null, html, source: source ?? null };
};
export const receivedPageId: typeof Store.receivedPageId = (crypto, base, id) =>
  `rp_${crypto.createHash('sha256').update(`${base}\0${id}`).digest('hex').slice(0, 32)}`;
export const receivedAccountPageId: typeof Store.receivedAccountPageId = (crypto, receiver, base, id) =>
  `ra_${crypto.createHash('sha256').update(`account\0${receiver.accountId}\0${receiver.deviceId}\0${base}\0${id}`).digest('hex').slice(0, 32)}`;
export const createReceivedPageStore: typeof Store.createReceivedPageStore = options => {
  const { shared, remove } = pageFiles<Store.ReceivedPage>(options, {
    schema, folder: 'received-pages', order: (a, b) => a.updatedAt - b.updatedAt,
  });
  return { ...shared, remove };
};
