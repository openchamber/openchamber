import { z } from 'zod';
import {
  fetchAccountHeads, fetchAccountPageDelivery, fetchPageInbox, fetchPageShare, postPageAnswer,
  type AccountCredential, type PageEndpoint,
} from '@openchamber/account-core';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type * as Pages from '../../../contracts/lib/share-pages/account-client.js';

export const RECIPIENT_DELIVERY_REFUSAL = "Pages can't go to this person's account; share a link with a PIN instead";
export const recipientDeliveryRefusal = () => new OpenChamberControlError(RECIPIENT_DELIVERY_REFUSAL, 403, { code: 'delivery_not_allowed' });
export const accountEnterpriseRefusal = () => new OpenChamberControlError(
  "Sending pages to people's accounts is off in enterprise mode.", 403, { code: 'enterprise_mode' });
export const accountDeliveryRefusal = () => new OpenChamberControlError(
  "Pages go to people by link with a PIN for now; sending to an account isn't available yet", 403, { code: 'account_delivery_unavailable' });
const bytes = z.string().regex(/^[A-Za-z0-9_-]*$/).transform(value => new Uint8Array(Buffer.from(value, 'base64url')));
const encode = (data: Uint8Array) => Buffer.from(data).toString('base64url');
const id = z.string().min(1).max(64);
const person = z.object({
  accountId: id, name: z.string().nullish(), deliveryAllowed: z.boolean().catch(false),
  keyspace: z.object({ incarnation: z.string(), heads: z.array(z.object({ bytes, signature: bytes })) }),
});
const sent = z.object({ shareId: z.string().min(1), expiresAt: z.number() });
const state = z.object({
  shareId: z.string(), status: z.enum(['open', 'answered', 'expired', 'cancelled', 'missing']),
  opens: z.array(z.object({ deviceId: z.string(), at: z.number() })).optional(), answeredAt: z.number().nullish(),
  answer: z.object({ answer: bytes, signature: bytes, deviceId: id }).nullish(),
}).transform(({ shareId, status, opens, answeredAt, answer }) => ({
  shareId, status, opens: opens ?? null, answeredAt: answeredAt ?? null, answer: answer ?? null,
}));
const batch = z.object({ states: z.array(z.unknown()) });
const refusal = z.object({ error: z.string().optional(), code: z.string().optional(), status: z.string().optional(), state: z.unknown().optional() });
const handled = binding<(status: number, operation: 'lookup' | 'send' | 'close', code?: string | null) => boolean>('account.pageRefusal');
export class AccountPagesError extends Error {
  status: number;
  code: string | null;
  refusal: z.infer<typeof refusal>;
  constructor(message: string, status: number, details: z.infer<typeof refusal>) {
    super(message);
    this.name = 'AccountPagesError';
    this.status = status;
    this.code = details.error ?? details.code ?? null;
    this.refusal = details;
  }
}
export const createAccountPagesClient: typeof Pages.createAccountPagesClient = ({
  relayFor, isEnterpriseMode, fetchImpl = (...args) => fetch(...args),
}) => {
  const beforeRequest = () => { if (isEnterpriseMode()) throw accountEnterpriseRefusal(); };
  const endpoint = (credential: AccountCredential, base: string): PageEndpoint =>
    ({ base, token: credential.token, fetch: fetchImpl, beforeRequest });
  const relayOf = (credential: AccountCredential) => {
    const relay = relayFor(credential.apiUrl);
    if (!relay) throw new OpenChamberControlError(
      'Account pages require an HTTPS relay. Set OPENCHAMBER_ACCOUNT_RELAY_URL for this account API.', 503, { code: 'no_account_relay' });
    return relay;
  };
  const relay = (credential: AccountCredential) => `${relayOf(credential)}/a`;
  async function request<T extends z.ZodType>(schema: T, credential: AccountCredential, url: string, body?: string, timeout = 30000): Promise<z.output<T>> {
    beforeRequest();
    const headers = new Headers({ authorization: `Bearer ${credential.token}`, accept: 'application/json' });
    if (body !== undefined) headers.set('content-type', 'application/json');
    const response = await fetchImpl(url, {
      method: body === undefined ? 'GET' : 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(timeout),
    });
    const value = await response.json().catch(() => null);
    if (!response.ok) {
      const details = refusal.safeParse(value).data ?? {};
      const reason = details.error ?? details.code;
      throw new AccountPagesError(`The service answered ${response.status}${reason ? ` (${reason})` : ''}`, response.status, details);
    }
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new AccountPagesError('The service answered in an unknown shape', 502, {});
    return parsed.data;
  }
  const close = (credential: AccountCredential, key: string, body = '{}') =>
    request(state, credential, `${relay(credential)}/${encodeURIComponent(key)}/close`, body);
  return {
    relayOf,
    async lookup(credential, email) {
      try {
        const url = `${credential.apiUrl.replace(/\/+$/, '')}/v1/people?email=${encodeURIComponent(email)}`;
        const reply = await request(person, credential, url);
        return reply.deliveryAllowed ? { accountId: reply.accountId, name: reply.name ?? null, ...reply.keyspace } : null;
      } catch (error) {
        if (error instanceof AccountPagesError && handled(error.status, 'lookup')) return null;
        throw error;
      }
    },
    heads: async (credential, account) => ({ heads: await fetchAccountHeads(endpoint(credential, credential.apiUrl), account) }),
    deliveryAvailable: credential => fetchAccountPageDelivery(endpoint(credential, credential.apiUrl)),
    async send(credential, upload) {
      try {
        const { shareId, recipientAccountId, kind, wantsAnswer, expiresAt, document, wraps, manifest } = upload;
        return await request(sent, credential, relay(credential), JSON.stringify({
          shareId, recipientAccountId, kind, wantsAnswer, expiresAt, document: encode(document), wraps,
          manifest: { context: encode(manifest.context), digest: encode(manifest.digest), signature: encode(manifest.signature), deviceId: manifest.deviceId },
        }), 300000);
      } catch (error) {
        if (!(error instanceof AccountPagesError && handled(error.status, 'send', error.code))) throw error;
        return { shareId: upload.shareId, expiresAt: upload.expiresAt };
      }
    },
    inbox: async credential => fetchPageInbox(endpoint(credential, relayOf(credential))),
    share: async (credential, key) => fetchPageShare(endpoint(credential, relayOf(credential)), key),
    answer: async (credential, key, answer) => postPageAnswer(endpoint(credential, relayOf(credential)), key, answer),
    async states(credential, ids) {
      const result: Pages.AccountShareState[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const entries = await request(batch, credential, `${relay(credential)}/states`, JSON.stringify({ ids: ids.slice(i, i + 50) }));
        for (const raw of entries.states) {
          const parsed = state.safeParse(raw);
          if (parsed.success) result.push(parsed.data);
        }
      }
      return result;
    },
    close: async (credential, key) => close(credential, key),
    async closeIfUnanswered(credential, key) {
      try { return { closed: await close(credential, key, JSON.stringify({ ifUnanswered: true })), answered: null }; }
      catch (error) {
        if (error instanceof AccountPagesError && handled(error.status, 'close', error.refusal.error)) {
          const parsed = state.safeParse(error.refusal.state);
          if (parsed.success) return { closed: null, answered: parsed.data };
        }
        throw error;
      }
    },
  };
};
