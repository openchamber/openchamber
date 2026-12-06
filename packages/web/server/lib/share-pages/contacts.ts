import { z } from 'zod';
import { ContactError, safetyCode, verifyContact, type AccountCredential, type ContactProblem, type SignedHead, type VerifiedContact } from '@openchamber/account-core';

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
  confirmed: z.boolean(),
  firstSeenAt: z.number(),
});

const fileSchema = z.object({
  version: z.literal(1),
  accounts: z.record(z.string(), z.object({ contacts: z.record(z.string(), contactSchema) })),
});

export type Contact = z.infer<typeof contactSchema>;

export type ContactOutcome =
  | { outcome: 'ready'; contact: VerifiedContact; stored: Contact }
  | { outcome: 'first-contact'; contact: VerifiedContact; safetyCode: string; name: string | null }
  | { outcome: 'keys-changed'; contact: VerifiedContact; safetyCode: string; previousSafetyCode: string; stored: Contact; name: string | null }
  | { outcome: 'refused'; problem: ContactProblem; message: string }
  | { outcome: 'no-account' };

const staleContact = () => new OpenChamberControlError('Their keys changed meanwhile; compare the new safety code', 409, { code: 'safety_code_changed' });

export const createContactStore = (options: ShareStoreOptions) => {
  const file = createJsonFile(options, 'contacts.json', fileSchema, () => ({ version: 1 as const, accounts: {} }));
  const now = options.now ?? Date.now;

  const contactsOf = (data: z.infer<typeof fileSchema>, own: string) => {
    data.accounts[own] ??= { contacts: {} };
    return data.accounts[own].contacts;
  };

  const get = async (own: string, accountId: string) => (await file.read()).accounts[own]?.contacts[accountId] ?? null;

  const byEmail = async (own: string, email: string) => Object.values((await file.read()).accounts[own]?.contacts ?? {}).find((contact) => contact.emails.includes(email)) ?? null;

  const pin = (own: string, verified: VerifiedContact, { email, emailOwner, label, name, confirmed, replaces }: {
    email: string | null; emailOwner: string | null; label: string; name: string | null; confirmed: boolean; replaces: string | null;
  }) => file.update((data) => {
    const contacts = contactsOf(data, own);
    const existing = contacts[verified.accountId];
    const sameRoot = existing?.root === verified.root;
    if (existing && !sameRoot && existing.root !== replaces) throw staleContact();
    const owner = email ? Object.values(contacts).find((contact) => contact.emails.includes(email))?.accountId ?? null : null;
    if (owner && owner !== verified.accountId && owner !== emailOwner) throw staleContact();
    if (owner && email && owner !== verified.accountId) {
      const previous = contacts[owner];
      if (previous) contacts[owner] = { ...previous, emails: previous.emails.filter((entry) => entry !== email) };
    }
    const kept = sameRoot ? existing : null;
    contacts[verified.accountId] = {
      accountId: verified.accountId,
      emails: [...new Set([...(existing?.emails ?? []), ...(email ? [email] : [])])],
      label: existing && !email ? existing.label : label,
      name: name ?? existing?.name ?? null,
      root: verified.root,
      incarnation: verified.incarnation,
      head: kept && kept.head.seq > verified.head.seq ? kept.head : verified.head,
      confirmed: confirmed || (kept?.confirmed ?? false),
      firstSeenAt: kept?.firstSeenAt ?? now(),
    };
  });

  const resolve = (own: string, { accountId, heads, email, name }: { accountId: string; heads: SignedHead[]; email: string | null; name: string | null }) => file.update(async (data): Promise<ContactOutcome> => {
    const contacts = data.accounts[own]?.contacts ?? {};
    const bound = email ? Object.values(contacts).find((contact) => contact.emails.includes(email)) ?? null : null;
    const known = bound ?? contacts[accountId] ?? null;
    const outcome = await checkChain(accountId, heads, known, name);
    if (outcome.outcome !== 'ready') return outcome;
    if (outcome.contact.head.seq > outcome.stored.head.seq) contacts[accountId] = { ...outcome.stored, head: outcome.contact.head };
    if (email && !bound) return { outcome: 'first-contact', contact: outcome.contact, safetyCode: await safetyCode(outcome.contact.root), name };
    return outcome;
  });

  const markConfirmed = (own: string, accountId: string, root: string) => file.update((data) => {
    const contacts = contactsOf(data, own);
    const current = contacts[accountId];
    if (!current || current.root !== root) throw staleContact();
    contacts[accountId] = { ...current, confirmed: true };
  });

  return { get, byEmail, pin, resolve, markConfirmed };
};

export type ContactStore = ReturnType<typeof createContactStore>;

const pinOf = (contact: Contact) => ({ accountId: contact.accountId, root: contact.root, incarnation: contact.incarnation, head: contact.head });

const checkChain = async (accountId: string, heads: SignedHead[], stored: Contact | null, name: string | null): Promise<ContactOutcome> => {
  try {
    const contact = await verifyContact(accountId, heads, stored ? pinOf(stored) : null);
    if (!stored) return { outcome: 'first-contact', contact, safetyCode: await safetyCode(contact.root), name };
    return { outcome: 'ready', contact, stored };
  } catch (error) {
    if (!(error instanceof ContactError)) throw error;
    if (!stored || (error.problem !== 'root-changed' && error.problem !== 'account-mismatch')) return { outcome: 'refused', problem: error.problem, message: error.message };
    try {
      const contact = await verifyContact(accountId, heads, null);
      return { outcome: 'keys-changed', contact, safetyCode: await safetyCode(contact.root), previousSafetyCode: await safetyCode(stored.root), stored, name };
    } catch (fresh) {
      if (!(fresh instanceof ContactError)) throw fresh;
      return { outcome: 'refused', problem: fresh.problem, message: fresh.message };
    }
  }
};

export const resolveByEmail = async (contacts: ContactStore, client: AccountPagesClient, credential: AccountCredential, email: string): Promise<ContactOutcome> => {
  const found = await client.lookup(credential, email);
  if (!found) return { outcome: 'no-account' };
  return contacts.resolve(credential.accountId, { accountId: found.accountId, heads: found.heads, email, name: found.name });
};

export const resolveByAccount = async (contacts: ContactStore, client: AccountPagesClient, credential: AccountCredential, accountId: string): Promise<ContactOutcome> => {
  const found = await client.heads(credential, accountId);
  return contacts.resolve(credential.accountId, { accountId, heads: found.heads, email: null, name: null });
};
