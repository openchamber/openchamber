import { z } from 'zod';
import { ContactError, verifyContact, type AccountCredential, type ContactProblem, type SignedHead, type VerifiedContact } from '@openchamber/account-core';

import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ShareStoreOptions } from './contracts.js';
import type { AccountPagesClient } from './account-client.js';
import { createJsonFile } from './json-file.js';

const contactSchema = z.object({
  accountId: z.string().min(1),
  emails: z.array(z.string()),
  label: z.string(),
  name: z.string().nullable(),
  root: z.string().min(1),
  incarnation: z.string(),
  head: z.object({ seq: z.number().int().min(1), digest: z.string().min(1) }),
  firstSeenAt: z.number(),
});

const fileSchema = z.object({
  version: z.literal(1),
  accounts: z.record(z.string(), z.object({ contacts: z.record(z.string(), contactSchema) })),
});

export type Contact = z.infer<typeof contactSchema>;

export type ContactOutcome =
  | { outcome: 'ready'; contact: VerifiedContact; stored: Contact }
  | { outcome: 'first-contact'; contact: VerifiedContact }
  | { outcome: 'keys-changed'; contact: VerifiedContact }
  | { outcome: 'refused'; problem: ContactProblem; message: string }
  | { outcome: 'no-account' };

const staleContact = () => new OpenChamberControlError('Their keys changed meanwhile; share a link with a PIN instead', 409, { code: 'contact_keys_changed' });

export const createContactStore = (options: ShareStoreOptions) => {
  const file = createJsonFile(options, 'contacts.json', fileSchema, () => ({ version: 1 as const, accounts: {} }));
  const now = options.now ?? Date.now;

  const contactsOf = (data: z.infer<typeof fileSchema>, own: string) => {
    data.accounts[own] ??= { contacts: {} };
    return data.accounts[own].contacts;
  };

  const get = async (own: string, accountId: string) => (await file.read()).accounts[own]?.contacts[accountId] ?? null;

  const pinIn = (contacts: Record<string, Contact>, verified: VerifiedContact, { email, label, name }: {
    email: string | null; label: string; name: string | null;
  }) => {
    const existing = contacts[verified.accountId];
    const sameRoot = existing?.root === verified.root;
    if (existing && !sameRoot) throw staleContact();
    const owner = email ? Object.values(contacts).find((contact) => contact.emails.includes(email))?.accountId ?? null : null;
    if (owner && owner !== verified.accountId) throw staleContact();
    if (existing && existing.head.seq === verified.head.seq && existing.head.digest !== verified.head.digest) throw staleContact();
    const kept = sameRoot ? existing : null;
    contacts[verified.accountId] = {
      accountId: verified.accountId,
      emails: [...new Set([...(existing?.emails ?? []), ...(email ? [email] : [])])],
      label: existing && !email ? existing.label : label,
      name: name ?? existing?.name ?? null,
      root: verified.root,
      incarnation: verified.incarnation,
      head: kept && kept.head.seq > verified.head.seq ? kept.head : verified.head,
      firstSeenAt: kept?.firstSeenAt ?? now(),
    };
  };

  const pin = (own: string, verified: VerifiedContact, details: Parameters<typeof pinIn>[2]) => (
    file.update((data) => pinIn(contactsOf(data, own), verified, details))
  );

  const resolve = (own: string, { accountId, heads, email, name }: { accountId: string; heads: SignedHead[]; email: string | null; name: string | null }, label?: string) => file.update(async (data): Promise<ContactOutcome> => {
    const contacts = data.accounts[own]?.contacts ?? {};
    const bound = email ? Object.values(contacts).find((contact) => contact.emails.includes(email)) ?? null : null;
    const known = bound ?? contacts[accountId] ?? null;
    const outcome = await checkChain(accountId, heads, known);
    if (label !== undefined && email && outcome.outcome === 'first-contact' && outcome.contact.devices.length > 0) {
      pinIn(contactsOf(data, own), outcome.contact, { email, label, name });
      return outcome;
    }
    if (outcome.outcome !== 'ready') return outcome;
    if (outcome.contact.head.seq > outcome.stored.head.seq) contacts[accountId] = { ...outcome.stored, head: outcome.contact.head };
    if (label !== undefined && email && !bound && outcome.contact.devices.length > 0) {
      pinIn(contacts, outcome.contact, { email, label, name });
    }
    return outcome;
  });

  return { get, pin, resolve };
};

export type ContactStore = ReturnType<typeof createContactStore>;

const pinOf = (contact: Contact) => ({ accountId: contact.accountId, root: contact.root, incarnation: contact.incarnation, head: contact.head });

const checkChain = async (accountId: string, heads: SignedHead[], stored: Contact | null): Promise<ContactOutcome> => {
  try {
    const contact = await verifyContact(accountId, heads, stored ? pinOf(stored) : null);
    if (!stored) return { outcome: 'first-contact', contact };
    return { outcome: 'ready', contact, stored };
  } catch (error) {
    if (!(error instanceof ContactError)) throw error;
    if (!stored || (error.problem !== 'root-changed' && error.problem !== 'account-mismatch')) return { outcome: 'refused', problem: error.problem, message: error.message };
    try {
      const contact = await verifyContact(accountId, heads, null);
      return { outcome: 'keys-changed', contact };
    } catch (fresh) {
      if (!(fresh instanceof ContactError)) throw fresh;
      return { outcome: 'refused', problem: fresh.problem, message: fresh.message };
    }
  }
};

export const resolveRecipient = async (contacts: ContactStore, client: AccountPagesClient, credential: AccountCredential, email: string, label: string, accountId: string | null): Promise<ContactOutcome> => {
  if (accountId) {
    const found = await client.heads(credential, accountId);
    return contacts.resolve(credential.accountId, { accountId, heads: found.heads, email, name: null }, label);
  }
  const found = await client.lookup(credential, email);
  if (!found) return { outcome: 'no-account' };
  return contacts.resolve(credential.accountId, { accountId: found.accountId, heads: found.heads, email, name: found.name }, label);
};

export const resolveByAccount = async (contacts: ContactStore, client: AccountPagesClient, credential: AccountCredential, accountId: string): Promise<ContactOutcome> => {
  const found = await client.heads(credential, accountId);
  return contacts.resolve(credential.accountId, { accountId, heads: found.heads, email: null, name: null });
};
