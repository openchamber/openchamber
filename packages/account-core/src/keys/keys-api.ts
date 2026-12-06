import { z } from 'zod';

import { fromBase64Url, toBase64Url } from '../bytes.ts';
import { fetchText } from '../fetch-timeout.ts';
import type { SignedHead } from '../head.ts';
import { parseJsonText, type JsonValue } from '../json.ts';
import { keysStatusSchema, type HeadWire } from '../protocol.ts';


export class KeysApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly enrolmentStatus: string | null;

  constructor(code: string, status: number, detail?: string, enrolmentStatus: string | null = null) {
    super(`Account keys request failed: ${code} (${status})${detail ? `: ${detail}` : ''}`);
    this.name = 'KeysApiError';
    this.code = code;
    this.status = status;
    this.enrolmentStatus = enrolmentStatus;
  }
}

const b64 = z.string().regex(/^[A-Za-z0-9_-]*$/);
const headWireSchema = z.object({ bytes: b64, signature: b64 });

const pendingEnrolmentSchema = z.object({
  id: z.string(),
  deviceId: z.string(),
  createdAt: z.number(),
  encPub: z.string().optional(),
  signPub: z.string().optional(),
  enrolNonce: z.string().optional(),
  tag: z.string().optional(),
  commit: b64.nullable().optional(),
  challenge: z.object({ nonce: b64, deviceId: z.string() }).nullable().optional(),
  reveal: b64.nullable().optional(),
});
export type PendingEnrolmentWire = z.infer<typeof pendingEnrolmentSchema>;

export const keysServerStatusSchema = keysStatusSchema.extend({ pendingEnrolments: z.array(pendingEnrolmentSchema) });
export type KeysServerStatus = z.infer<typeof keysServerStatusSchema>;

const ceremonyAnswerSchema = z.object({ ok: z.literal(true), head: z.object({ seq: z.number(), digest: z.string() }) });
export type CeremonyAnswer = z.infer<typeof ceremonyAnswerSchema>;

const accountDeviceSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  kind: z.string(),
  platform: z.string().nullable().catch(null),
  current: z.boolean().catch(false),
});
export type AccountDevice = z.infer<typeof accountDeviceSchema>;

export const headToWire = (head: SignedHead): HeadWire => ({ bytes: toBase64Url(head.bytes), signature: toBase64Url(head.signature) });
export const headFromWire = (wire: HeadWire): SignedHead => ({ bytes: fromBase64Url(wire.bytes), signature: fromBase64Url(wire.signature) });

export type CeremonyBody = { prevHead: string; head: HeadWire; wrap: string };
export type SetupBody = { head: HeadWire; keyring: string; wrap: string; recoveryWrap: string; recoveryBox: string; recoveryAdmissionHash: string };
export type EnrolmentBody = { id: string; encPub: string; signPub: string; enrolNonce: string; tag: string; commit?: string };
export type CutoverCommit = { oid: string; deleted: false; body?: string; blobId?: string; size: number; digest: string };
export type RotateBody = {
  prevHead: string;
  head: HeadWire;
  keyring: string;
  wraps: { deviceId: string; wrap: string }[];
  recoveryWrap: string;
  namespaces: { namespace: string; baseVersion: number; cutover: CutoverCommit }[];
  newRecovery?: { recoveryBox: string; recoveryAdmissionHash: string };
};

const REQUEST_TIMEOUT_MS = 20_000;

type RequestBody = SetupBody | EnrolmentBody | CeremonyBody | RotateBody | { admission: string } | { nonce: string } | { secret: string } | Record<string, never>;

const errorBodySchema = z.object({ error: z.string().optional(), message: z.string().optional(), status: z.string().optional() });

const readJson = (text: string): JsonValue => {
  try {
    return text ? parseJsonText(text) : null;
  } catch {
    return null;
  }
};

export type KeysApiOptions = {
  baseUrl: string;
  token: () => Promise<string>;
  fetchImpl?: typeof fetch;
  userAgent?: string;
};

export const createKeysApi = (options: KeysApiOptions) => {
  const fetchImpl = options.fetchImpl ?? fetch;

  const call = async <Schema extends z.ZodType>(method: string, route: string, schema: Schema, body?: RequestBody): Promise<z.output<Schema>> => {
    const headers = new Headers({ accept: 'application/json', authorization: `Bearer ${await options.token()}` });
    if (options.userAgent) headers.set('user-agent', options.userAgent);
    if (body !== undefined) headers.set('content-type', 'application/json');
    let reply: { response: Response; text: string };
    try {
      reply = await fetchText(fetchImpl, new URL(route, options.baseUrl), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
      }, REQUEST_TIMEOUT_MS);
    } catch (error) {
      throw new KeysApiError('offline', 0, error instanceof Error ? error.message : String(error));
    }
    const { response } = reply;
    const parsed = readJson(reply.text);
    if (!response.ok) {
      const errorBody = errorBodySchema.safeParse(parsed);
      const named = errorBody.success ? errorBody.data.error : undefined;
      const code = named ?? (response.status === 401 ? 'unauthorized' : response.status >= 500 ? 'server_error' : `http_${response.status}`);
      throw new KeysApiError(code, response.status, errorBody.success ? errorBody.data.message : undefined, errorBody.success ? errorBody.data.status ?? null : null);
    }
    const result = schema.safeParse(parsed);
    if (!result.success) throw new KeysApiError('bad_response', response.status);
    return result.data;
  };

  const ok = z.object({ ok: z.literal(true) }).passthrough();

  return {
    status: () => call('GET', '/v1/keys', keysServerStatusSchema),
    heads: async (after = 0) => (await call('GET', `/v1/keys/heads?after=${after}`, z.object({ heads: z.array(headWireSchema) }))).heads.map(headFromWire),
    keyring: async () => {
      const answer = await call('GET', '/v1/keys/keyring', z.object({ keyring: b64, generation: z.number().int() }));
      return { keyring: fromBase64Url(answer.keyring), generation: answer.generation };
    },
    wrap: async () => {
      const answer = await call('GET', '/v1/keys/wrap', z.object({ wrap: b64, generation: z.number().int() }));
      return { wrap: fromBase64Url(answer.wrap), generation: answer.generation };
    },
    setup: (body: SetupBody) => call('POST', '/v1/keys/setup', ceremonyAnswerSchema, body),
    createEnrolment: (body: EnrolmentBody) => call('POST', '/v1/keys/enrolments', z.object({ expiresAt: z.number() }), body),
    enrolment: async (id: string) => {
      const answer = await call('GET', `/v1/keys/enrolments/${encodeURIComponent(id)}`, z.object({
        status: z.enum(['pending', 'approved', 'denied', 'expired', 'failed', 'cancelled']), wrap: b64.optional(),
        challenge: z.object({ nonce: b64, deviceId: z.string() }).nullable().optional(), reveal: b64.nullable().optional(),
      }));
      return { status: answer.status, wrap: answer.wrap ? fromBase64Url(answer.wrap) : null, challenge: answer.challenge ?? null, reveal: answer.reveal ?? null };
    },
    challengeEnrolment: async (id: string, nonce: string) => {
      try {
        await call('POST', `/v1/keys/enrolments/${encodeURIComponent(id)}/challenge`, z.object({ challenge: z.object({ nonce: b64, deviceId: z.string() }) }), { nonce });
        return 'set' as const;
      } catch (error) {
        if (error instanceof KeysApiError && error.code === 'challenge_set') return 'taken' as const;
        throw error;
      }
    },
    revealEnrolment: async (id: string, secret: string) => {
      try {
        await call('POST', `/v1/keys/enrolments/${encodeURIComponent(id)}/reveal`, ok, { secret });
      } catch (error) {
        if (error instanceof KeysApiError && error.code === 'reveal_set') return;
        throw error;
      }
    },
    approve: (id: string, body: CeremonyBody) => call('POST', `/v1/keys/enrolments/${encodeURIComponent(id)}/approve`, ceremonyAnswerSchema, body),
    failEnrolment: async (id: string) => (await call('POST', `/v1/keys/enrolments/${encodeURIComponent(id)}/fail`, z.object({ status: z.string() }).passthrough())).status,
    cancelEnrolment: async (id: string): Promise<'cancelled' | 'approved' | 'ended'> => {
      try {
        await call('DELETE', `/v1/keys/enrolments/${encodeURIComponent(id)}`, z.object({ status: z.literal('cancelled') }));
        return 'cancelled';
      } catch (error) {
        if (error instanceof KeysApiError && error.code === 'enrolment_not_pending') return error.enrolmentStatus === 'approved' ? 'approved' : 'ended';
        if (error instanceof KeysApiError && error.status === 404) return 'ended';
        throw error;
      }
    },
    denyEnrolment: async (id: string) => { await call('POST', `/v1/keys/enrolments/${encodeURIComponent(id)}/deny`, ok, {}); },
    rotate: (body: RotateBody) => call('POST', '/v1/keys/rotate', ceremonyAnswerSchema, body),
    openRecovery: async (admission: Uint8Array) => {
      const answer = await call('POST', '/v1/keys/recovery/open', z.object({ recoveryBox: b64, recoveryWrap: b64, heads: z.array(headWireSchema), keyring: b64 }),
        { admission: toBase64Url(admission) });
      return {
        recoveryBox: fromBase64Url(answer.recoveryBox),
        recoveryWrap: fromBase64Url(answer.recoveryWrap),
        heads: answer.heads.map(headFromWire),
        keyring: fromBase64Url(answer.keyring),
      };
    },
    addSelf: (body: CeremonyBody) => call('POST', '/v1/keys/devices/self', ceremonyAnswerSchema, body),
    devices: async () => (await call('GET', '/v1/devices', z.object({ devices: z.array(accountDeviceSchema) }))).devices,
  };
};

export type KeysApi = ReturnType<typeof createKeysApi>;
