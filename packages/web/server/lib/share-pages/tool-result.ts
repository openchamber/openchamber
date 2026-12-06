import { isAccountRecipient } from './account-send.js';
import type { ShareGroup } from './store.js';

type ShareRecipient = ShareGroup['recipients'][number];
type ShareResultStatus = Exclude<ShareRecipient['status'], 'open' | 'locked' | 'answered' | 'no-account'> | 'sent' | 'link-ready';
type RecipientToolStatus =
  | { label: string; status: ShareResultStatus }
  | { label: string; status: 'no-account'; email: string };

const recipientToolStatus = (recipient: ShareRecipient): RecipientToolStatus => {
  const { label, status } = recipient;
  if (status === 'open' || status === 'locked' || status === 'answered') {
    if (isAccountRecipient(recipient)) return { label, status: recipient.account.posted ? 'sent' : 'preparing' };
    return { label, status: recipient.url ? 'link-ready' : 'preparing' };
  }
  if (status === 'no-account') {
    return isAccountRecipient(recipient) ? { label, status, email: recipient.email } : { label, status: 'failed' };
  }
  return { label, status };
};

export const shareToolSnapshot = ({ expiresAt, recipients }: ShareGroup) => ({
  expiresAt,
  recipients: recipients.map(recipientToolStatus),
});

const recipientStatusText = (recipient: RecipientToolStatus) => {
  switch (recipient.status) {
    case 'confirm': return `awaiting your approval: compare ${recipient.label}'s safety code and send from the card`;
    case 'no-account': return `needs a decision: no OpenChamber account for ${recipient.email}; send a link from the card`;
    case 'draft': return 'draft: nothing is sent until you press Send in the card';
    case 'preparing': return "being prepared; the card shows when it's sent or if it needs you to act";
    case 'link-ready': return 'link ready: copy the link and PIN from the card and send them yourself';
    case 'sent': return 'sent';
    case 'failed': return 'failed; see the card';
    case 'expired': return 'expired; see the card';
    case 'cancelled': return 'withdrawn';
  }
};

export const renderShareResult = (title: string, { recipients, expiresAt }: ReturnType<typeof shareToolSnapshot>) => ({
  title,
  shared: { recipients, expiresAt: new Date(expiresAt).toISOString() },
  note: [
    'The chat card shows the current status. Report only the status shown for each recipient at the time of this call. Sent means the relay accepted the page; receipt is unconfirmed.',
    ...recipients.map((recipient) => `${recipient.label}: ${recipientStatusText(recipient)}`),
    "Each answer arrives later in this session as an <openchamber-share-answer> message. End your turn or go on with other work; don't wait, poll or ask the user to paste the answer.",
  ].join('\n'),
});
