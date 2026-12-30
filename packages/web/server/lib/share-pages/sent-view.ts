import { accountViewOf } from './account-send.js';
import type { ShareGroup } from './store.js';

type ShareRecipient = ShareGroup['recipients'][number];

export const deadlineOf = (group: ShareGroup, recipient: ShareRecipient) => recipient.expiresAt ?? group.expiresAt;
export const sentAtOf = (group: ShareGroup, recipient: ShareRecipient) => recipient.sentAt ?? group.createdAt;

export const linkOf = (recipient: ShareRecipient) => ({
  link: recipient.url ? `${recipient.url}#${recipient.linkKey}` : null,
  pin: recipient.shareId ? recipient.pin : null,
});

const pageInfo = (group: ShareGroup) => ({
  sessionId: group.sessionId,
  callId: group.callId,
  createdAt: group.createdAt,
  archivedAt: group.archivedAt ?? null,
  title: group.title,
  kind: group.kind,
  expectAnswer: group.expectAnswer,
  expiresAt: group.expiresAt,
});

const recipientInfo = (group: ShareGroup, recipient: ShareRecipient) => ({
  recipientId: recipient.recipientId,
  label: recipient.label,
  ...accountViewOf(recipient),
  status: recipient.status,
  expiresAt: deadlineOf(group, recipient),
  sentAt: recipient.url || recipient.account?.posted || recipient.answer || (recipient.status === 'cancelled' && recipient.reached)
    ? sentAtOf(group, recipient) : null,
  openedAt: recipient.opens.at(-1) ?? null,
  answeredAt: recipient.answeredAt,
  delivered: recipient.delivery?.delivered ?? null,
});

export const sentPageSummary = (group: ShareGroup) => ({
  ...pageInfo(group),
  documentReady: group.documentState === 'ready',
  recipients: group.recipients.map((recipient) => recipientInfo(group, recipient)),
});

export const viewOf = (group: ShareGroup) => ({
  ...pageInfo(group),
  summary: group.summary,
  documentState: group.documentState,
  message: group.message ?? null,
  plan: group.plan ?? null,
  recipients: group.recipients.map((recipient) => ({
    ...recipientInfo(group, recipient),
    dismissed: recipient.dismissed,
    ...linkOf(recipient),
    opens: recipient.opens,
    answer: recipient.answer ? {
      summary: recipient.answer.summary,
      data: recipient.answer.data,
      submittedAt: recipient.answer.submittedAt,
    } : null,
    answerSummary: recipient.answer?.summary ?? null,
    error: recipient.error,
  })),
});
