import { z } from 'zod';

import type { JsonValue } from '@/lib/opencode/model';
import { runtimeFetch } from '@/lib/runtime-fetch';


const SHARE_RECIPIENT_STATUSES = ['draft', 'preparing', 'confirm', 'no-account', 'open', 'locked', 'answered', 'expired', 'cancelled', 'failed'] as const;

const optionalText = z.string().nullish().catch(null).transform((value) => value || null);
const optionalTime = z.number().finite().nullish().catch(null).transform((value) => value ?? null);

const accountFields = {
  delivery: z.enum(['link', 'account']).catch('link'),
  email: optionalText,
};

const sentRecipientSchema = z.object({
  recipientId: z.string().min(1),
  label: z.string(),
  ...accountFields,
  status: z.enum(SHARE_RECIPIENT_STATUSES).catch('preparing'),
  expiresAt: optionalTime,
  sentAt: optionalTime,
  openedAt: optionalTime,
  answeredAt: optionalTime,
  delivered: z.boolean().nullable().default(null),
});

export type SentPageRecipient = z.infer<typeof sentRecipientSchema>;

const recipientSchema = sentRecipientSchema.extend({
  dismissed: z.boolean().optional(),
  link: optionalText,
  pin: optionalText,
  opens: z.array(z.number().finite()).catch([]),
  answer: z.object({ summary: z.string(), data: z.json(), submittedAt: optionalTime }).nullable().default(null),
  answerSummary: optionalText,
  error: optionalText,
});

export type ShareRecipient = z.infer<typeof recipientSchema>;

const planStepSchema = z.object({ id: z.string().min(1), title: z.string(), detail: optionalText });

export type SharePlanStep = z.infer<typeof planStepSchema>;

const sentPageSchema = z.object({
  sessionId: z.string().min(1),
  callId: z.string().min(1),
  createdAt: z.number().finite(),
  archivedAt: optionalTime,
  title: z.string().catch(''),
  kind: z.string().catch(''),
  expectAnswer: z.boolean().catch(true),
  expiresAt: optionalTime,
  documentReady: z.boolean(),
  recipients: z.array(sentRecipientSchema).min(1),
});

export type SentPageItem = z.infer<typeof sentPageSchema>;

const sharePageGroupSchema = sentPageSchema.omit({ documentReady: true }).extend({
  sessionId: z.string().default(''),
  callId: z.string().default(''),
  createdAt: z.number().finite().default(0),
  summary: optionalText,
  documentState: z.enum(['preparing', 'ready']).catch('ready'),
  message: optionalText,
  plan: z.array(planStepSchema).nullish().catch(null).transform((value) => value ?? null),
  recipients: z.array(recipientSchema),
});

export type SharePageGroup = z.infer<typeof sharePageGroupSchema>;

const errorSchema = z.object({ error: z.string().min(1), code: z.string().min(1).optional(), sent: z.boolean().optional().catch(undefined) }).catch({ error: '' });

export class SharePageRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null, readonly sent = false) {
    super(message);
  }
}

export const shareRequestFailure = async (response: Response, fallback: string): Promise<SharePageRequestError> => {
  const payload = errorSchema.parse(await response.json().catch(() => null));
  return new SharePageRequestError(payload.error || `${fallback} (${response.status})`, response.status, payload.code ?? null, payload.sent === true);
};


export const isSharingTurnedOff = (error: Error): boolean => (
  error instanceof SharePageRequestError && error.status === 403 && error.code === 'enterprise_mode'
);

const groupPath = (sessionId: string, callId: string) => (
  `/api/openchamber/sessions/${encodeURIComponent(sessionId)}/share-pages/${encodeURIComponent(callId)}`
);

const postJson = (body: Record<string, JsonValue>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function fetchSharePageGroup(sessionId: string, callId: string): Promise<SharePageGroup> {
  const response = await runtimeFetch(groupPath(sessionId, callId));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not read the shared page');
  return sharePageGroupSchema.parse(await response.json());
}

export async function fetchSentPages(): Promise<SentPageItem[]> {
  const response = await runtimeFetch('/api/openchamber/share-pages/sent');
  if (!response.ok) throw await shareRequestFailure(response, 'Could not read sent pages');
  const { pages } = z.object({ pages: z.array(z.unknown()) }).parse(await response.json());
  const valid = pages.flatMap((entry) => {
    const page = sentPageSchema.safeParse(entry);
    return page.success ? [page.data] : [];
  });
  if (pages.length && !valid.length) throw new Error('Could not read sent pages');
  return valid;
}

export async function setSentPageArchived(sessionId: string, callId: string, archived: boolean): Promise<void> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/archive`, postJson({ archived }));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not update the page archive');
  z.object({ archived: z.literal(archived) }).parse(await response.json());
}

export type SharePageSource = { format: 'ui' | 'html' | 'message' | 'plan'; text: string; summary: string | null };

export async function postSharePageDocument(sessionId: string, callId: string, document: { html: string; title: string; source: SharePageSource }): Promise<SharePageGroup> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/document`, postJson(document));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not upload the shared page');
  return sharePageGroupSchema.parse(await response.json());
}

export async function cancelSharePageRecipient(sessionId: string, callId: string, recipientId: string): Promise<SharePageGroup | null> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/recipients/${encodeURIComponent(recipientId)}/cancel`, { method: 'POST' });
  if (!response.ok) throw await shareRequestFailure(response, 'Could not cancel the link');
  return sharePageGroupSchema.safeParse(await response.json().catch(() => null)).data ?? null;
}

const previewSchema = z.object({ html: z.string().min(1) });

export async function fetchSharePagePreview(sessionId: string, callId: string): Promise<string> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/preview`);
  if (!response.ok) throw await shareRequestFailure(response, 'Could not open the shared page');
  return previewSchema.parse(await response.json()).html;
}

export async function dismissSharePageRecipient(sessionId: string, callId: string, recipientId: string): Promise<SharePageGroup> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/recipients/${encodeURIComponent(recipientId)}/dismiss`, { method: 'POST' });
  if (!response.ok) throw await shareRequestFailure(response, 'Could not remove it from the list');
  return sharePageGroupSchema.parse(await response.json());
}

export async function resendSharePageRecipient(sessionId: string, callId: string, recipientId: string): Promise<SharePageGroup> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/recipients/${encodeURIComponent(recipientId)}/resend`, { method: 'POST' });
  if (!response.ok) throw await shareRequestFailure(response, 'Could not make a new link');
  return sharePageGroupSchema.parse(await response.json());
}

export async function convertSharePageRecipientToLink(sessionId: string, callId: string, recipientId: string): Promise<SharePageGroup> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/recipients/${encodeURIComponent(recipientId)}/contact`, postJson({ action: 'use-link' }));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not switch to a link');
  return sharePageGroupSchema.parse(await response.json());
}

export async function sendSharePageMessage(sessionId: string, callId: string, message: string): Promise<SharePageGroup> {
  const response = await runtimeFetch(`${groupPath(sessionId, callId)}/send`, postJson({ message }));
  if (!response.ok) throw await shareRequestFailure(response, 'Could not send the message');
  return sharePageGroupSchema.parse(await response.json());
}
