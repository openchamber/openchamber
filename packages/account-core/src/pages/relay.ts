import { z } from 'zod';

import { fromBase64Url, toBase64Url } from '../bytes.ts';
import { fetchText, parseUrl, type FetchLike } from '../fetch-timeout.ts';
import type { SignedHead } from '../head.ts';

const REQUEST_TIMEOUT_MS = 30_000;

const ACCOUNT_RELAY_FOR_API = new Map([
  ['https://api.openchamber.dev', 'https://relay.openchamber.dev'],
  ['https://api-staging.openchamber.dev', 'https://relay-staging.openchamber.dev'],
]);

export const accountRelayOrigin = (apiUrl: string, override: string | null = null): string | null => {
  if (override?.trim()) {
    const parsed = parseUrl(override.trim());
    return parsed && parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.origin : null;
  }
  const api = parseUrl(apiUrl);
  return api ? ACCOUNT_RELAY_FOR_API.get(api.origin) ?? null : null;
};

export type PageEndpoint = { base: string; token: string; fetch?: FetchLike; beforeRequest?: () => void };

const b64 = z.string().regex(/^[A-Za-z0-9_-]*$/);
const shareStatusSchema = z.enum(['open', 'answered', 'expired', 'cancelled', 'missing']);
const refusalSchema = z.object({ error: z.string().optional(), code: z.string().optional(), status: z.string().optional(), state: z.unknown().optional() });

export const pageInboxEntrySchema = z.object({
  shareId: z.string().min(1).max(64),
  fromAccountId: z.string().min(1).max(64),
  kind: z.string(),
  wantsAnswer: z.boolean(),
  expiresAt: z.number(),
  createdAt: z.number(),
  status: shareStatusSchema,
});
export type PageInboxEntry = z.infer<typeof pageInboxEntrySchema>;

const pageShareSchema = z.object({
  document: b64,
  wrap: b64,
  manifest: z.object({ context: b64, digest: b64, signature: b64, deviceId: z.string().min(1).max(64) }),
  kind: z.string(),
  wantsAnswer: z.boolean(),
  expiresAt: z.number(),
  status: shareStatusSchema,
  fromAccountId: z.string().min(1).max(64),
});

export type PageShare = {
  document: Uint8Array;
  wrap: Uint8Array;
  manifest: { context: Uint8Array; digest: Uint8Array; signature: Uint8Array; deviceId: string };
  kind: string;
  wantsAnswer: boolean;
  expiresAt: number;
  status: z.infer<typeof shareStatusSchema>;
  fromAccountId: string;
};
export type PageGone = { gone: 'missing' | 'expired' | 'cancelled' | 'answered' };
export type SignedPageAnswer = { answer: Uint8Array; signature: Uint8Array; deviceId: string };

export class PageEndpointError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly refusal: z.infer<typeof refusalSchema>;

  constructor(message: string, status: number, refusal: z.infer<typeof refusalSchema>) {
    super(message);
    this.name = 'PageEndpointError';
    this.status = status;
    this.code = refusal.error ?? refusal.code ?? null;
    this.refusal = refusal;
  }
}

export class PageMalformedError extends PageEndpointError {
  constructor(message: string) {
    super(message, 502, {});
    this.name = 'PageMalformedError';
  }
}

const decoded = <Result>(read: () => Result): Result => {
  try {
    return read();
  } catch (error) {
    throw new PageMalformedError(`The service answered with a malformed field: ${error instanceof Error ? error.message : 'unreadable'}`);
  }
};

const call = async <Schema extends z.ZodType>(endpoint: PageEndpoint, schema: Schema, path: string, body?: string): Promise<z.output<Schema>> => {
  endpoint.beforeRequest?.();
  const headers = new Headers({ authorization: `Bearer ${endpoint.token}`, accept: 'application/json' });
  if (body !== undefined) headers.set('content-type', 'application/json');
  const { response, text } = await fetchText(endpoint.fetch ?? fetch, `${endpoint.base.replace(/\/+$/, '')}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body,
    redirect: 'error',
  }, REQUEST_TIMEOUT_MS);
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const refusal = refusalSchema.safeParse(parsed);
    const details = refusal.success ? refusal.data : {};
    const code = details.error ?? details.code;
    throw new PageEndpointError(`The service answered ${response.status}${code ? ` (${code})` : ''}`, response.status, details);
  }
  const result = schema.safeParse(parsed);
  if (!result.success) throw new PageMalformedError('The service answered in an unknown shape');
  return result.data;
};

const accountDeliverySchema = z.object({ account: z.object({ pageDelivery: z.boolean().catch(false) }) });

export const fetchAccountPageDelivery = async (api: PageEndpoint): Promise<boolean> => {
  try {
    return (await call(api, accountDeliverySchema, '/v1/account')).account.pageDelivery;
  } catch (error) {
    if (error instanceof PageEndpointError && (error.status === 403 || error.status === 404)) return false;
    throw error;
  }
};

export const fetchAccountHeads = async (api: PageEndpoint, accountId: string): Promise<SignedHead[]> => {
  const reply = await call(api, z.object({ incarnation: z.string(), heads: z.array(z.object({ bytes: b64, signature: b64 })) }), `/v1/people/${encodeURIComponent(accountId)}/heads?after=0`);
  return decoded(() => reply.heads.map((head) => ({ bytes: fromBase64Url(head.bytes), signature: fromBase64Url(head.signature) })));
};

export const fetchPageInbox = async (relay: PageEndpoint): Promise<PageInboxEntry[]> => (await call(relay, z.object({ shares: z.array(z.unknown()) }), '/a/inbox')).shares
  .flatMap((entry) => {
    const parsed = pageInboxEntrySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });

const goneSchema = z.object({ status: z.enum(['expired', 'cancelled', 'answered']) });

export const fetchPageShare = async (relay: PageEndpoint, shareId: string): Promise<PageShare | PageGone> => {
  let reply;
  try {
    reply = await call(relay, pageShareSchema, `/a/${encodeURIComponent(shareId)}`);
  } catch (error) {
    if (!(error instanceof PageEndpointError)) throw error;
    if (error.status === 404) return { gone: 'missing' };
    const gone = error.status === 410 ? goneSchema.safeParse(error.refusal) : null;
    if (gone?.success) return { gone: gone.data.status };
    throw error;
  }
  return decoded(() => ({
    ...reply,
    document: fromBase64Url(reply.document),
    wrap: fromBase64Url(reply.wrap),
    manifest: { context: fromBase64Url(reply.manifest.context), digest: fromBase64Url(reply.manifest.digest), signature: fromBase64Url(reply.manifest.signature), deviceId: reply.manifest.deviceId },
  }));
};

const ANSWER_REFUSALS = ['answered', 'expired', 'cancelled'] as const;

export const postPageAnswer = async (relay: PageEndpoint, shareId: string, signed: SignedPageAnswer): Promise<{ ok: true } | { ok: false; status: typeof ANSWER_REFUSALS[number] }> => {
  try {
    await call(relay, z.object({ ok: z.literal(true) }), `/a/${encodeURIComponent(shareId)}/answer`,
      JSON.stringify({ answer: toBase64Url(signed.answer), signature: toBase64Url(signed.signature), deviceId: signed.deviceId }));
    return { ok: true };
  } catch (error) {
    const refused = error instanceof PageEndpointError && error.status === 409 ? error : null;
    const closedAs = ANSWER_REFUSALS.find((status) => status === refused?.refusal.status || status === refused?.code);
    if (closedAs) return { ok: false, status: closedAs };
    throw error;
  }
};
