import { z } from 'zod';

import type { JsonValue } from '@/lib/opencode/model';
import { phoneAccountsOn } from '@/lib/account/phoneAccountSwitch';
import { isCapacitorApp } from '@/lib/platform';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { shareRequestFailure } from '@/lib/share-pages/api';

import { isPhonePageId } from './phoneIds';


const BASE = '/api/openchamber/received-pages';

const RECEIVED_PAGE_STATUSES = ['open', 'locked', 'answered', 'expired', 'cancelled', 'missing'] as const;

const optionalText = z.string().nullish().catch(null).transform((value) => value || null);

const senderSchema = z.object({
  label: z.string(),
  contact: z.enum(['confirmed', 'unconfirmed', 'keys-changed']).catch('unconfirmed'),
}).nullish().catch(null).transform((value) => value ?? null);

export type ReceivedPageSender = NonNullable<z.infer<typeof senderSchema>>;

const receivedPageSchema = z.object({
  receivedId: z.string().min(1),
  archivedAt: z.number().finite().nullish(),
  shareId: optionalText,
  host: z.string(),
  status: z.enum(RECEIVED_PAGE_STATUSES).catch('missing'),
  kind: optionalText,
  wantsAnswer: z.boolean().catch(false),
  expiresAt: z.number().finite().nullish().catch(null).transform((value) => value ?? null),
  attemptsLeft: z.number().finite().nullish().catch(null).transform((value) => value ?? null),
  opened: z.boolean().catch(false),
  title: optionalText,
  source: z.object({
    format: z.enum(['ui', 'html', 'message', 'plan']),
    text: z.string(),
    summary: optionalText,
    steps: z.array(z.object({ id: z.string(), title: z.string(), detail: optionalText })).optional().catch(undefined),
  }).nullish().catch(null).transform((value) => value ?? null),
  answer: z.object({
    summary: z.string(),
    data: z.json().catch(null),
    submittedAt: z.number().finite(),
  }).nullish().catch(null).transform((value) => value ?? null),
  via: z.enum(['link', 'account']).catch('link'),
  sender: senderSchema,
  pinRejected: z.boolean().optional().catch(undefined),
});

export type ReceivedPage = z.infer<typeof receivedPageSchema>;

const receivedPageItemSchema = receivedPageSchema.omit({ source: true, answer: true, pinRejected: true }).extend({
  createdAt: z.number().finite().catch(0),
  answer: z.object({ summary: z.string(), submittedAt: z.number().finite() }).nullish().catch(null).transform((value) => value ?? null),
});

export type ReceivedPageItem = z.infer<typeof receivedPageItemSchema>;

const receivedPageListSchema = z.object({ pages: z.array(z.unknown()) });

const configSchema = z.object({
  available: z.boolean().catch(false),
  bases: z.array(z.string()).catch([]),
});

export type ReceivedPagesConfig = z.infer<typeof configSchema>;

const pagePath = (receivedId: string, suffix = '') => `${BASE}/${encodeURIComponent(receivedId)}${suffix}`;

const json = (body: Record<string, JsonValue>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const readPage = async (response: Response, fallback: string): Promise<ReceivedPage> => {
  if (!response.ok) throw await shareRequestFailure(response, fallback);
  return receivedPageSchema.parse(await response.json());
};

export async function fetchReceivedPagesConfig(): Promise<ReceivedPagesConfig> {
  const response = await runtimeFetch(`${BASE}/config`);
  if (!response.ok) throw await shareRequestFailure(response, 'Could not read the shared pages settings');
  return configSchema.parse(await response.json());
}

const phonePages = () => import('@/lib/account/phonePagesNative').then((module) => module.phonePages());

const hasServer = () => !isCapacitorApp() || Boolean(getRuntimeApiBaseUrl());

export const mergeReceivedPages = (server: PromiseSettledResult<ReceivedPageItem[]>, phone: ReceivedPageItem[]): ReceivedPageItem[] => {
  if (server.status === 'rejected') {
    if (phone.length > 0) return phone;
    throw server.reason;
  }
  const onPhone = new Set(phone.map((page) => page.shareId).filter(Boolean));
  return [...phone, ...server.value.filter((page) => !page.shareId || !onPhone.has(page.shareId))].sort((left, right) => right.createdAt - left.createdAt);
};

export async function fetchReceivedPages(): Promise<ReceivedPageItem[]> {
  const [server, phone] = await Promise.allSettled([
    hasServer() ? fetchServerReceivedPages() : Promise.resolve([]),
    phoneAccountsOn() ? phonePages().then((pages) => pages.list()) : Promise.resolve([]),
  ]);
  if (phone.status === 'rejected' && server.status === 'fulfilled' && !server.value.length) throw phone.reason;
  return mergeReceivedPages(server, phone.status === 'fulfilled' ? phone.value : []);
}

async function fetchServerReceivedPages(): Promise<ReceivedPageItem[]> {
  const response = await runtimeFetch(BASE);
  if (!response.ok) throw await shareRequestFailure(response, 'Could not read the shared pages');
  const { pages } = receivedPageListSchema.parse(await response.json());
  const valid = pages.flatMap((entry) => {
    const page = receivedPageItemSchema.safeParse(entry);
    return page.success ? [page.data] : [];
  });
  if (pages.length && !valid.length) throw new Error('Could not read received pages');
  return valid;
}

export async function setReceivedPageArchived(receivedId: string, archived: boolean): Promise<void> {
  if (isPhonePageId(receivedId)) return (await phonePages()).setArchived(receivedId, archived);
  const response = await runtimeFetch(pagePath(receivedId, '/archive'), json({ archived }));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not update the page archive');
  z.object({ archived: z.literal(archived) }).parse(await response.json());
}

export async function registerReceivedPage(url: string): Promise<ReceivedPage> {
  return readPage(await runtimeFetch(BASE, json({ url })), 'Could not read the share link');
}

export async function fetchReceivedPage(receivedId: string): Promise<ReceivedPage> {
  if (isPhonePageId(receivedId)) return (await phonePages()).get(receivedId);
  return readPage(await runtimeFetch(pagePath(receivedId)), 'Could not read the shared page');
}

export async function refreshReceivedPage(receivedId: string): Promise<ReceivedPage> {
  if (isPhonePageId(receivedId)) {
    const pages = await phonePages();
    await pages.sync();
    return pages.get(receivedId);
  }
  return readPage(await runtimeFetch(pagePath(receivedId, '/status'), { method: 'POST' }), 'Could not read the shared page');
}

export async function openReceivedPage(receivedId: string, pin: string): Promise<ReceivedPage> {
  return readPage(await runtimeFetch(pagePath(receivedId, '/open'), json({ pin })), 'Could not open the shared page');
}

const documentSchema = z.object({ html: z.string() });

export async function fetchReceivedPageDocument(receivedId: string): Promise<string> {
  if (isPhonePageId(receivedId)) return (await phonePages()).html(receivedId);
  const response = await runtimeFetch(pagePath(receivedId, '/document'));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not read the shared page');
  return documentSchema.parse(await response.json()).html;
}

export async function answerReceivedPage(receivedId: string, answer: { data: JsonValue; summary: string }): Promise<ReceivedPage> {
  if (isPhonePageId(receivedId)) return (await phonePages()).answer(receivedId, answer);
  return readPage(await runtimeFetch(pagePath(receivedId, '/answer'), json(answer)), 'Could not send the answer');
}
