import { z } from 'zod';
import { fetchAccountHeads, fetchAccountPageDelivery, fetchPageInbox, fetchPageShare, postPageAnswer, type AccountCredential, type PageEndpoint, type SignedHead } from '@openchamber/account-core';

import { OpenChamberControlError } from '../openchamber-control/error.js';

const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;
const MAX_STATE_BATCH = 50;

const ACCOUNT_ENTERPRISE_ERROR = 'Sending pages to people\'s accounts is off in enterprise mode.';
export const accountEnterpriseRefusal = () => new OpenChamberControlError(ACCOUNT_ENTERPRISE_ERROR, 403, { code: 'enterprise_mode' });
export const accountDeliveryRefusal = () => new OpenChamberControlError(
  "Pages go to people by link with a PIN for now; sending to an account isn't available yet",
  403,
  { code: 'account_delivery_unavailable' },
);
export const RECIPIENT_DELIVERY_REFUSAL = "Pages can't go to this person's account; share a link with a PIN instead";
export const recipientDeliveryRefusal = () => new OpenChamberControlError(RECIPIENT_DELIVERY_REFUSAL, 403, { code: 'delivery_not_allowed' });

const b64 = z.string().regex(/^[A-Za-z0-9_-]*$/);
const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'base64url'));
const text = (value: Uint8Array) => Buffer.from(value).toString('base64url');

const headsSchema = z.array(z.object({ bytes: b64, signature: b64 }));
const lookupSchema = z.object({
  accountId: z.string().min(1).max(64),
  name: z.string().nullish(),
  keyspace: z.object({ incarnation: z.string(), heads: headsSchema }),
  deliveryAllowed: z.boolean().catch(false),
});
const sentSchema = z.object({ shareId: z.string().min(1), expiresAt: z.number() });
const statusSchema = z.enum(['open', 'answered', 'expired', 'cancelled', 'missing']);
const signedAnswerSchema = z.object({ answer: b64, signature: b64, deviceId: z.string().min(1).max(64) });
const stateSchema = z.object({
  shareId: z.string(),
  status: statusSchema,
  opens: z.array(z.object({ deviceId: z.string(), at: z.number() })).optional(),
  answeredAt: z.number().nullish(),
  answer: signedAnswerSchema.nullish(),
});
const statesSchema = z.object({ states: z.array(z.unknown()) });
const refusalSchema = z.object({ error: z.string().optional(), code: z.string().optional(), status: z.string().optional(), state: z.unknown().optional() });
const answeredRefusalSchema = z.object({ error: z.literal('answered'), state: stateSchema });

type Refusal = z.infer<typeof refusalSchema>;

export class AccountPagesError extends Error {
  status: number;
  code: string | null;
  refusal: Refusal;

  constructor(message: string, status: number, refusal: Refusal) {
    super(message);
    this.name = 'AccountPagesError';
    this.status = status;
    this.code = refusal.error ?? refusal.code ?? null;
    this.refusal = refusal;
  }
}

export type AccountShareStatus = z.infer<typeof statusSchema>;
export type SignedAnswer = { answer: Uint8Array; signature: Uint8Array; deviceId: string };
export type AccountShareState = { shareId: string; status: AccountShareStatus; opens: { deviceId: string; at: number }[] | null; answeredAt: number | null; answer: SignedAnswer | null };
export type AccountShareUpload = {
  shareId: string;
  recipientAccountId: string;
  kind: string;
  wantsAnswer: boolean;
  expiresAt: number;
  document: Uint8Array;
  wraps: Record<string, string>;
  manifest: { context: Uint8Array; digest: Uint8Array; signature: Uint8Array; deviceId: string };
};

const signedHeads = (heads: z.infer<typeof headsSchema>): SignedHead[] => heads.map((head) => ({ bytes: bytes(head.bytes), signature: bytes(head.signature) }));

const readState = ({ shareId, status, opens, answeredAt, answer }: z.infer<typeof stateSchema>): AccountShareState => ({
  shareId, status, opens: opens ?? null, answeredAt: answeredAt ?? null,
  answer: answer ? { answer: bytes(answer.answer), signature: bytes(answer.signature), deviceId: answer.deviceId } : null,
});

const refusalOf = (error: Error, status: number) => error instanceof AccountPagesError && error.status === status ? error : null;

export interface AccountPagesClientOptions {
  relayFor: (apiUrl: string) => string | null;
  isEnterpriseMode: () => boolean;
  fetchImpl?: typeof fetch;
}

export const createAccountPagesClient = ({ relayFor, isEnterpriseMode, fetchImpl = (...args) => fetch(...args) }: AccountPagesClientOptions) => {
  const request = async <Schema extends z.ZodType>(schema: Schema, credential: AccountCredential, url: string, init: { method?: string; body?: string; timeoutMs?: number } = {}): Promise<z.infer<Schema>> => {
    if (isEnterpriseMode()) throw accountEnterpriseRefusal();
    const headers = new Headers({ authorization: `Bearer ${credential.token}`, accept: 'application/json' });
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    const response = await fetchImpl(url, {
      method: init.method ?? 'GET',
      headers,
      body: init.body,
      redirect: 'error',
      signal: AbortSignal.timeout(init.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const parsed = refusalSchema.safeParse(await response.json().catch(() => null));
      const refusal = parsed.success ? parsed.data : {};
      const code = refusal.error ?? refusal.code;
      throw new AccountPagesError(`The service answered ${response.status}${code ? ` (${code})` : ''}`, response.status, refusal);
    }
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new AccountPagesError('The service answered in an unknown shape', 502, {});
    return parsed.data;
  };

  const endpoint = (credential: AccountCredential, base: string): PageEndpoint => ({
    base,
    token: credential.token,
    fetch: fetchImpl,
    beforeRequest: () => {
      if (isEnterpriseMode()) throw accountEnterpriseRefusal();
    },
  });
  const api = (credential: AccountCredential, path: string) => `${credential.apiUrl.replace(/\/+$/, '')}${path}`;
  const relayOf = (credential: AccountCredential) => {
    const relay = relayFor(credential.apiUrl);
    if (!relay) throw new OpenChamberControlError('Account pages require an HTTPS relay. Set OPENCHAMBER_ACCOUNT_RELAY_URL for this account API.', 503, { code: 'no_account_relay' });
    return relay;
  };
  const relay = (credential: AccountCredential, path: string) => `${relayOf(credential)}/a${path}`;
  const post = (body: string) => ({ method: 'POST', body });

  const lookup = async (credential: AccountCredential, email: string) => {
    let reply;
    try {
      reply = await request(lookupSchema, credential, api(credential, `/v1/people?email=${encodeURIComponent(email)}`));
    } catch (error) {
      if (error instanceof AccountPagesError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    }
    if (!reply.deliveryAllowed) return null;
    return { accountId: reply.accountId, name: reply.name ?? null, incarnation: reply.keyspace.incarnation, heads: signedHeads(reply.keyspace.heads) };
  };

  const heads = async (credential: AccountCredential, accountId: string) => ({ heads: await fetchAccountHeads(endpoint(credential, credential.apiUrl), accountId) });
  const deliveryAvailable = (credential: AccountCredential) => fetchAccountPageDelivery(endpoint(credential, credential.apiUrl));

  const send = async (credential: AccountCredential, upload: AccountShareUpload) => {
    try {
      return await request(sentSchema, credential, relay(credential, ''), {
        timeoutMs: UPLOAD_TIMEOUT_MS,
        ...post(JSON.stringify({
          shareId: upload.shareId,
          recipientAccountId: upload.recipientAccountId,
          kind: upload.kind,
          wantsAnswer: upload.wantsAnswer,
          expiresAt: upload.expiresAt,
          document: text(upload.document),
          wraps: upload.wraps,
          manifest: {
            context: text(upload.manifest.context),
            digest: text(upload.manifest.digest),
            signature: text(upload.manifest.signature),
            deviceId: upload.manifest.deviceId,
          },
        })),
      });
    } catch (error) {
      if (error instanceof Error && refusalOf(error, 409)?.code === 'share_exists') return { shareId: upload.shareId, expiresAt: upload.expiresAt };
      throw error;
    }
  };

  const inbox = async (credential: AccountCredential) => fetchPageInbox(endpoint(credential, relayOf(credential)));

  const share = async (credential: AccountCredential, shareId: string) => fetchPageShare(endpoint(credential, relayOf(credential)), shareId);

  const answer = async (credential: AccountCredential, shareId: string, signed: SignedAnswer) => postPageAnswer(endpoint(credential, relayOf(credential)), shareId, signed);

  const states = async (credential: AccountCredential, ids: string[]) => {
    const result: AccountShareState[] = [];
    for (let index = 0; index < ids.length; index += MAX_STATE_BATCH) {
      const reply = await request(statesSchema, credential, relay(credential, '/states'), post(JSON.stringify({ ids: ids.slice(index, index + MAX_STATE_BATCH) })));
      for (const entry of reply.states) {
        const state = stateSchema.safeParse(entry);
        if (state.success) result.push(readState(state.data));
      }
    }
    return result;
  };

  const close = async (credential: AccountCredential, shareId: string) => (
    readState(await request(stateSchema, credential, relay(credential, `/${encodeURIComponent(shareId)}/close`), post(JSON.stringify({}))))
  );

  const closeIfUnanswered = async (credential: AccountCredential, shareId: string) => {
    try {
      return { closed: readState(await request(stateSchema, credential, relay(credential, `/${encodeURIComponent(shareId)}/close`), post(JSON.stringify({ ifUnanswered: true })))), answered: null };
    } catch (error) {
      const refused = error instanceof Error ? refusalOf(error, 409) : null;
      const answered = refused ? answeredRefusalSchema.safeParse(refused.refusal) : null;
      if (answered?.success) return { closed: null, answered: readState(answered.data.state) };
      throw error;
    }
  };

  return { relayOf, lookup, heads, deliveryAvailable, send, inbox, share, answer, states, close, closeIfUnanswered };
};

export type AccountPagesClient = ReturnType<typeof createAccountPagesClient>;
