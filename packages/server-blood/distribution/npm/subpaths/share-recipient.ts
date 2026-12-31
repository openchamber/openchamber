import { binding } from './native.js';
import type * as Sender from '../contracts/lib/share-pages/account-send.js';

export const isAccountRecipient = binding<typeof Sender.isAccountRecipient>('account.shareRecipient');
export const accountViewOf: typeof Sender.accountViewOf = row => ({
  delivery: isAccountRecipient(row) ? 'account' : 'link', email: row.email ?? null,
});
