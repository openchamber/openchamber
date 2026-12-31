import { z } from 'zod';
import { type AccountCredential, type ContactProblem, type SignedHead, type VerifiedContact } from '../../vendor/account-core/index.js';
import type { ShareStoreOptions } from './contracts.js';
import type { AccountPagesClient } from './account-client.js';
declare const contactSchema: z.ZodObject<{
    accountId: z.ZodString;
    emails: z.ZodArray<z.ZodString>;
    label: z.ZodString;
    name: z.ZodNullable<z.ZodString>;
    root: z.ZodString;
    incarnation: z.ZodString;
    head: z.ZodObject<{
        seq: z.ZodNumber;
        digest: z.ZodString;
    }, z.core.$strip>;
    firstSeenAt: z.ZodNumber;
}, z.core.$strip>;
export type Contact = z.infer<typeof contactSchema>;
export type ContactOutcome = {
    outcome: 'ready';
    contact: VerifiedContact;
    stored: Contact;
} | {
    outcome: 'first-contact';
    contact: VerifiedContact;
} | {
    outcome: 'keys-changed';
    contact: VerifiedContact;
} | {
    outcome: 'refused';
    problem: ContactProblem;
    message: string;
} | {
    outcome: 'no-account';
};
export declare const createContactStore: (options: ShareStoreOptions) => {
    get: (own: string, accountId: string) => Promise<{
        accountId: string;
        emails: string[];
        label: string;
        name: string | null;
        root: string;
        incarnation: string;
        head: {
            seq: number;
            digest: string;
        };
        firstSeenAt: number;
    }>;
    pin: (own: string, verified: VerifiedContact, details: Parameters<(contacts: Record<string, Contact>, verified: VerifiedContact, { email, label, name }: {
        email: string | null;
        label: string;
        name: string | null;
    }) => void>[2]) => Promise<void>;
    resolve: (own: string, { accountId, heads, email, name }: {
        accountId: string;
        heads: SignedHead[];
        email: string | null;
        name: string | null;
    }, label?: string) => Promise<ContactOutcome>;
};
export type ContactStore = ReturnType<typeof createContactStore>;
export declare const resolveRecipient: (contacts: ContactStore, client: AccountPagesClient, credential: AccountCredential, email: string, label: string, accountId: string | null) => Promise<ContactOutcome>;
export declare const resolveByAccount: (contacts: ContactStore, client: AccountPagesClient, credential: AccountCredential, accountId: string) => Promise<ContactOutcome>;
export {};
