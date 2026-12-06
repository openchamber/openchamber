import type { ShareContactConfirm, WaitingPage } from '@/lib/share-pages/api';

export type BundledPage = { callId: string; recipientId: string; title: string };

export type ContactBundleRole =
  | { role: 'leader'; pages: BundledPage[] }
  | { role: 'follower'; leader: BundledPage }
  | null;

type Shown = { callId: string; recipientId: string; status: string; confirm: ShareContactConfirm | null };

export const contactAnchorId = (page: Pick<BundledPage, 'callId' | 'recipientId'>): string => (
  `share-contact-${page.callId}-${page.recipientId}`.replace(/[^\w-]/g, '_')
);

export function contactBundleRole(pages: readonly WaitingPage[] | null, sessionId: string, shown: Shown): ContactBundleRole {
  const confirm = shown.status === 'confirm' ? shown.confirm : null;
  if (!pages || !confirm || confirm.reason !== 'first-contact' || !confirm.accountId || !confirm.root) return null;
  const members = pages
    .filter((page) => page.sessionId === sessionId)
    .flatMap((page) => page.recipients.flatMap((recipient) => (
      recipient.status === 'confirm'
        && recipient.confirm?.reason === 'first-contact'
        && recipient.confirm.accountId === confirm.accountId
        && recipient.confirm.root === confirm.root
        ? [{ callId: page.callId, recipientId: recipient.recipientId, title: page.title, sentAt: recipient.sentAt }]
        : []
    )))
    .sort((left, right) => left.sentAt - right.sentAt || left.callId.localeCompare(right.callId));
  if (members.length < 2 || !members.some((member) => member.callId === shown.callId && member.recipientId === shown.recipientId)) return null;
  const [leader] = members;
  const bundled = members.map(({ callId, recipientId, title }) => ({ callId, recipientId, title }));
  return leader.callId === shown.callId && leader.recipientId === shown.recipientId
    ? { role: 'leader', pages: bundled }
    : { role: 'follower', leader: bundled[0] };
}
