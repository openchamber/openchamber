import { binding } from '../../native.js';
import { RECIPIENT_DELIVERY_REFUSAL } from './account-client.js';
import type * as Tool from '../../../contracts/lib/share-pages/tool-result.js';

type Row = Parameters<typeof Tool.shareToolSnapshot>[0]['recipients'][number];
type Status = ReturnType<typeof Tool.shareToolSnapshot>['recipients'][number];
const status = binding<(row: Row) => Status>('account.shareStatus');
const descriptions = {
  confirm: 'not sent; use the link and PIN option in the card',
  'no-account': RECIPIENT_DELIVERY_REFUSAL,
  draft: 'draft: nothing is sent until you press Send in the card',
  preparing: "being prepared; the card shows when it's sent or if it needs you to act",
  'link-ready': 'link ready: copy the link and PIN from the card and send them yourself',
  sent: 'delivered to their OpenChamber account',
  failed: 'failed; see the card',
  expired: 'expired; see the card',
  cancelled: 'withdrawn',
};
export const shareToolSnapshot: typeof Tool.shareToolSnapshot = group => ({
  expiresAt: group.expiresAt, recipients: group.recipients.map(row => status(row)),
});
export const renderShareResult: typeof Tool.renderShareResult = (title, { recipients, expiresAt }) => ({
  title, shared: { recipients, expiresAt: new Date(expiresAt).toISOString() },
  note: [
    'The chat card shows the current status. Report only the status shown for each recipient at the time of this call. Sent means the relay accepted the page; receipt is unconfirmed.',
    ...recipients.map(row => `${row.label}: ${descriptions[row.status]}`),
    "Each answer arrives later in this session as an <openchamber-share-answer> message. End your turn or go on with other work; don't wait, poll or ask the user to paste the answer.",
  ].join('\n'),
});
