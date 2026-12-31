import { z } from 'zod';
import { ContactError, verifyContact, type SignedHead, type VerifiedContact } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { createJsonFile } from './json-file.js';
import type * as Contacts from '../../../contracts/lib/share-pages/contacts.js';

const required = z.string().min(1);
const contact = z.object({
  accountId: required, emails: z.string().array(), label: z.string(), name: z.string().nullable(), root: required,
  incarnation: z.string(), head: z.object({ seq: z.number().int().min(1), digest: required }), firstSeenAt: z.number(),
});
const schema = z.object({
  version: z.literal(1), accounts: z.record(z.string(), z.object({ contacts: z.record(z.string(), contact) })),
});
type AddressBook = z.infer<typeof schema>['accounts'][string]['contacts'];
type Details = Parameters<Contacts.ContactStore['pin']>[2];
const pin = binding<(stored: Contacts.Contact | undefined, verified: VerifiedContact, details: Details,
  owner: string | undefined, now: () => number) => Contacts.Contact | null>('account.contactPin');
const action = binding<(result: Contacts.ContactOutcome, label: string | undefined, email: string | null,
  bound: Contacts.Contact | undefined) => 'keep' | 'advance' | 'pin' | 'advance-pin'>('account.contactAction');
const ownerOf = (book: AddressBook, email: string | null) =>
  email ? Object.values(book).find(entry => entry.emails.includes(email)) : undefined;
async function check(id: string, heads: SignedHead[], stored?: Contacts.Contact): Promise<Contacts.ContactOutcome> {
  const previous = stored ? { accountId: stored.accountId, root: stored.root, incarnation: stored.incarnation, head: stored.head } : null;
  try {
    const verified = await verifyContact(id, heads, previous);
    return stored ? { outcome: 'ready', contact: verified, stored } : { outcome: 'first-contact', contact: verified };
  } catch (error) {
    if (!(error instanceof ContactError)) throw error;
    if (stored && (error.problem === 'root-changed' || error.problem === 'account-mismatch')) {
      try { return { outcome: 'keys-changed', contact: await verifyContact(id, heads, null) }; }
      catch (fresh) {
        if (!(fresh instanceof ContactError)) throw fresh;
        return { outcome: 'refused', problem: fresh.problem, message: fresh.message };
      }
    }
    return { outcome: 'refused', problem: error.problem, message: error.message };
  }
}
export const createContactStore: typeof Contacts.createContactStore = options => {
  const file = createJsonFile(options, 'contacts.json', schema, () => ({ version: 1 as const, accounts: {} }));
  const now = options.now ?? Date.now;
  function remember(book: AddressBook, verified: VerifiedContact, details: Details) {
    const next = pin(book[verified.accountId], verified, details, ownerOf(book, details.email)?.accountId, now);
    if (!next) throw new OpenChamberControlError('Their keys changed meanwhile; share a link with a PIN instead', 409, { code: 'contact_keys_changed' });
    book[verified.accountId] = next;
  }
  return {
    get: async (own, id) => (await file.read()).accounts[own]?.contacts[id] ?? null,
    pin: (own, verified, details) => file.update(data => {
      data.accounts[own] ??= { contacts: {} };
      remember(data.accounts[own].contacts, verified, details);
    }),
    resolve: (own, { accountId, heads, email, name }, label) => file.update(async data => {
      const book = data.accounts[own]?.contacts ?? {};
      const bound = ownerOf(book, email);
      const outcome = await check(accountId, heads, bound ?? book[accountId]);
      const change = action(outcome, label, email, bound);
      if (outcome.outcome === 'ready' && (change === 'advance' || change === 'advance-pin')) {
        book[accountId] = { ...outcome.stored, head: outcome.contact.head };
      }
      if ((change === 'pin' || change === 'advance-pin') && 'contact' in outcome && label !== undefined) {
        data.accounts[own] ??= { contacts: book };
        remember(book, outcome.contact, { email, label, name });
      }
      return outcome;
    }),
  };
};
export const resolveRecipient: typeof Contacts.resolveRecipient = async (contacts, client, credential, email, label, accountId) => {
  if (accountId) {
    const { heads } = await client.heads(credential, accountId);
    return contacts.resolve(credential.accountId, { accountId, heads, email, name: null }, label);
  }
  const found = await client.lookup(credential, email);
  if (!found) return { outcome: 'no-account' };
  return contacts.resolve(credential.accountId, { accountId: found.accountId, heads: found.heads, email, name: found.name }, label);
};
export const resolveByAccount: typeof Contacts.resolveByAccount = async (contacts, client, credential, accountId) => {
  const { heads } = await client.heads(credential, accountId);
  return contacts.resolve(credential.accountId, { accountId, heads, email: null, name: null });
};
