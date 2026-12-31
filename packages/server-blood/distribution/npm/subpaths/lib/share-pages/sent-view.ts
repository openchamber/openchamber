import { binding } from '../../native.js';
import type * as Sent from '../../../contracts/lib/share-pages/sent-view.js';

type Summary = ReturnType<typeof Sent.sentPageSummary>;
type Page = Parameters<typeof Sent.viewOf>[0];
const info = binding<(group: Page, row: Page['recipients'][number]) => Summary['recipients'][number]>('account.shareInfo');
export const deadlineOf: typeof Sent.deadlineOf = (group, row) => row.expiresAt ?? group.expiresAt;
export const sentAtOf: typeof Sent.sentAtOf = (group, row) => row.sentAt ?? group.createdAt;
export const linkOf: typeof Sent.linkOf = row => ({
  link: row.url ? `${row.url}#${row.linkKey}` : null, pin: row.shareId ? row.pin : null,
});
const page = ({ sessionId, callId, createdAt, archivedAt, title, kind, expectAnswer, expiresAt }: Page) =>
  ({ sessionId, callId, createdAt, archivedAt: archivedAt ?? null, title, kind, expectAnswer, expiresAt });
export const sentPageSummary: typeof Sent.sentPageSummary = group => ({
  ...page(group), documentReady: group.documentState === 'ready', recipients: group.recipients.map(row => info(group, row)),
});
export const viewOf: typeof Sent.viewOf = group => ({
  ...page(group), summary: group.summary, documentState: group.documentState, message: group.message ?? null, plan: group.plan ?? null,
  recipients: group.recipients.map(row => ({
    ...info(group, row), dismissed: row.dismissed, ...linkOf(row), opens: row.opens,
    answer: row.answer ? { summary: row.answer.summary, data: row.answer.data, submittedAt: row.answer.submittedAt } : null,
    answerSummary: row.answer?.summary ?? null, error: row.error,
  })),
});
