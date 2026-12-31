import { z } from 'zod';
import { binding } from '../../native.js';
import { pageFiles } from '../../page-files.js';
import type * as Store from '../../../contracts/lib/share-pages/store.js';

const text = z.string();
const required = text.min(1);
const optional = text.nullable();
const time = z.number();
const flag = z.boolean();
const account = z.object({
  ownAccountId: optional, contactAccountId: optional, shareId: optional, pageKey: optional, context: optional, manifest: optional,
  wrappedDeviceIds: text.array(), wraps: z.record(text, text), signature: optional, posted: flag, attempted: flag, sealedOnDisk: flag,
  confirm: z.object({ reason: z.enum(['first-contact', 'keys-changed']) }).nullish(),
});
const withdrawing = z.object({
  shareId: required, ownAccountId: required, contactAccountId: required, pageKey: required, context: required, manifest: required,
  wrappedDeviceIds: text.array(), deadline: time,
});
export const planStepSchema = z.object({ id: text, title: text, detail: optional });
export const documentSourceSchema = z.object({
  format: z.enum(['ui', 'html', 'message', 'plan']), text, summary: optional, steps: planStepSchema.array().optional(),
});
const via = z.enum(['link', 'account']).optional();
type Recipient = Store.ShareGroup['recipients'][number];
const migrate = binding<(entry: Recipient) => Recipient>('account.pageRecipient');
const recipient = z.object({
  recipientId: required, label: required, pin: text.regex(/^\d{6}$/), linkKey: required, shareId: optional, url: optional,
  status: z.enum(['draft', 'preparing', 'confirm', 'no-account', 'open', 'locked', 'answered', 'expired', 'cancelled', 'failed']),
  opens: time.array(), answeredAt: time.nullable(),
  answer: z.object({ summary: text, data: z.unknown(), submittedAt: time.nullable(), via }).nullable(),
  delivery: z.object({ messageId: text, delivered: flag }).nullable(), relayClosed: flag, error: optional,
  sentAt: time.optional(), expiresAt: time.optional(), dismissed: flag.optional(), reached: flag.optional(),
  via, email: text.nullish(), account: account.nullish(), withdrawing: withdrawing.array().optional(),
}).transform(entry => migrate(entry));
const schema = z.object({
  version: z.literal(1), id: text.regex(/^sp_[0-9a-f]{32}$/), sessionId: required, callId: required, title: text,
  kind: z.enum(['questionnaire', 'page', 'message', 'plan']), expectAnswer: flag, summary: optional, createdAt: time,
  archivedAt: time.nullish(), expiresAt: time, relayBase: required, documentState: z.enum(['preparing', 'ready']),
  documentSource: documentSourceSchema.nullish(), message: text.nullish(), plan: planStepSchema.array().nullish(),
  recipients: recipient.array().min(1),
});
export const shareGroupId: typeof Store.shareGroupId = (crypto, session, call) =>
  `sp_${crypto.createHash('sha256').update(`${session}\0${call}`).digest('hex').slice(0, 32)}`;
export const createSharePageStore: typeof Store.createSharePageStore = options => {
  const { shared, saveSealed, readSealed, removeSealed } = pageFiles<Store.ShareGroup>(options, {
    schema, folder: 'share-pages', order: (a, b) => a.createdAt - b.createdAt,
    sealed: group => group.recipients.map(entry => entry.recipientId),
  });
  const { load, save, saveDocument, readDocument, get, list } = shared;
  return { load, save, saveDocument, readDocument, saveSealed, readSealed, removeSealed, get, list };
};
