import {
  accountLinkText,
  browserLoginMessage,
  enrolmentCodeKey,
  enrolmentCommit,
  enrolmentMatchCode,
  enrolmentTag,
  ENROLMENT_NONCE_BYTES,
  ENROLMENT_SECRET_BYTES,
  formatEnrolmentCode,
  fromBase64Url,
  generateEnrolmentCode,
  newEnrolmentId,
  randomBytes,
  toBase64Url,
} from '@openchamber/account-core';
import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { withRuntimeBasePath } from '@/lib/runtime-url';

import { BrowserKeyStorageError, browserKeyIds, forgetBrowserKeys, loadBrowserKeys } from './browserKeys';

const BASE = '/auth/account/browser';
const ENROLMENT_STORAGE = 'openchamber.accountBrowserEnrolment';
export const BROWSER_STEP_PARAM = 'account_login';

const accountId = z.string().optional();

const answerSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('keys'), accountId: z.string() }),
  z.object({ state: z.literal('enrol'), accountId, keyspace: z.string(), deviceId: z.string(), ended: z.enum(['denied', 'expired', 'failed', 'cancelled', 'gone']).nullable() }),
  z.object({
    state: z.literal('waiting'), accountId, enrolmentId: z.string(), expiresAt: z.number(),
    challenge: z.object({ nonce: z.string(), approverSignPub: z.string() }).nullable(), revealed: z.boolean(),
  }),
  z.object({ state: z.literal('prove'), accountId, keyspace: z.string(), incarnation: z.string(), instanceId: z.string(), deviceId: z.string(), challenge: z.string() }),
  z.object({ state: z.literal('unavailable'), reason: z.enum(['needs_setup', 'not_ready', 'unknown']) }),
  z.object({ state: z.literal('ended'), accountId, reason: z.enum(['removed', 'refused', 'expired', 'cancelled', 'signed_out']) }),
  z.object({ state: z.literal('done'), returnPath: z.string() }),
]);

type StepAnswer = z.infer<typeof answerSchema>;

const pendingSchema = z.object({ enrolmentId: z.string(), code: z.string(), secret: z.string() });

export type BrowserStepProblem =
  | 'removed' | 'refused' | 'expired' | 'cancelled' | 'lost' | 'signed_out' | 'storage'
  | 'needs_setup' | 'not_ready' | 'unknown' | 'denied' | 'enrolment_expired' | 'enrolment_failed';

export type BrowserStepView =
  | { kind: 'working' }
  | { kind: 'code'; code: string; link: string; expiresAt: number; match: string | null }
  | { kind: 'problem'; reason: BrowserStepProblem }
  | { kind: 'done'; returnPath: string };

const TERMINAL: ReadonlySet<BrowserStepProblem> = new Set(['removed', 'refused', 'expired', 'cancelled', 'lost', 'signed_out', 'storage']);

export const isTerminalProblem = (view: BrowserStepView | null) => view?.kind === 'problem' && TERMINAL.has(view.reason);

const call = async (method: 'GET' | 'POST' | 'DELETE', route: string, body?: Record<string, string | number>): Promise<StepAnswer> => {
  const response = await runtimeFetch(`${BASE}${route}`, {
    method,
    credentials: 'include',
    headers: body ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const parsed = answerSchema.safeParse(await response.json().catch(() => null));
  if (parsed.success) return parsed.data;
  return response.status === 404 ? { state: 'ended', reason: 'expired' } : { state: 'unavailable', reason: 'unknown' };
};

const readPending = () => {
  try {
    return pendingSchema.parse(JSON.parse(window.sessionStorage.getItem(ENROLMENT_STORAGE) ?? 'null'));
  } catch {
    return null;
  }
};

const writePending = (pending: z.infer<typeof pendingSchema> | null) => {
  if (pending) window.sessionStorage.setItem(ENROLMENT_STORAGE, JSON.stringify(pending));
  else window.sessionStorage.removeItem(ENROLMENT_STORAGE);
};

const ENDED_ENROLMENT = {
  denied: 'denied', expired: 'enrolment_expired', failed: 'enrolment_failed', cancelled: 'enrolment_failed', gone: 'enrolment_failed',
} as const satisfies Record<'denied' | 'expired' | 'failed' | 'cancelled' | 'gone', BrowserStepProblem>;

const requireAccount = (value: string | undefined) => {
  if (!value) throw new Error('The sign-in step did not name the account');
  return value;
};

const enrol = async (answer: Extract<StepAnswer, { state: 'enrol' }>) => {
  const keys = await loadBrowserKeys(requireAccount(answer.accountId));
  const code = generateEnrolmentCode();
  const enrolmentId = newEnrolmentId();
  const nonce = randomBytes(ENROLMENT_NONCE_BYTES);
  const codeKey = await enrolmentCodeKey(code, nonce);
  const tag = await enrolmentTag({ codeKey, keyspace: answer.keyspace, enrolmentId, deviceId: answer.deviceId, encPub: keys.encPublicKey, signPub: keys.signPublicKey });
  const secret = randomBytes(ENROLMENT_SECRET_BYTES);
  writePending({ enrolmentId, code, secret: toBase64Url(secret) });
  return call('POST', '/enrolment', { id: enrolmentId, enrolNonce: toBase64Url(nonce), tag: toBase64Url(tag), commit: toBase64Url(await enrolmentCommit(secret)) });
};

const showCode = async (answer: Extract<StepAnswer, { state: 'waiting' }>, pending: z.infer<typeof pendingSchema>): Promise<BrowserStepView> => {
  const account = requireAccount(answer.accountId);
  const keys = await loadBrowserKeys(account);
  const match = answer.challenge
    ? await enrolmentMatchCode({
      secret: fromBase64Url(pending.secret), nonce: fromBase64Url(answer.challenge.nonce), enrolmentId: pending.enrolmentId,
      encPub: keys.encPublicKey, signPub: keys.signPublicKey, approverSignPub: fromBase64Url(answer.challenge.approverSignPub),
    })
    : null;
  return {
    kind: 'code', code: formatEnrolmentCode(pending.code), expiresAt: answer.expiresAt, match,
    link: accountLinkText({ type: 'add-device', accountId: account, enrolmentId: pending.enrolmentId, code: pending.code }),
  };
};

const prove = async (answer: Extract<StepAnswer, { state: 'prove' }>) => {
  const keys = await loadBrowserKeys(requireAccount(answer.accountId));
  const at = Date.now();
  const message = await browserLoginMessage({
    keyspace: answer.keyspace, incarnation: answer.incarnation, instanceId: answer.instanceId, browserDeviceId: answer.deviceId, challenge: answer.challenge, at,
  });
  return call('POST', '/prove', { at, sig: toBase64Url(await keys.sign(message)) });
};

const advance = async (start: StepAnswer): Promise<BrowserStepView> => {
  let answer = start;
  for (;;) {
    switch (answer.state) {
      case 'keys': {
        const keys = await loadBrowserKeys(answer.accountId).catch((error: unknown) => {
          if (error instanceof BrowserKeyStorageError) return null;
          throw error;
        });
        if (!keys) {
          await call('DELETE', '');
          return { kind: 'problem', reason: 'storage' };
        }
        answer = await call('POST', '/keys', { encPub: keys.encPub, signPub: keys.signPub });
        break;
      }
      case 'enrol':
        if (answer.ended) return { kind: 'problem', reason: ENDED_ENROLMENT[answer.ended] };
        answer = await enrol(answer);
        break;
      case 'waiting': {
        const pending = readPending();
        if (pending?.enrolmentId !== answer.enrolmentId) {
          await call('DELETE', '');
          return { kind: 'problem', reason: 'lost' };
        }
        if (answer.challenge && !answer.revealed) {
          answer = await call('POST', '/enrolment/reveal', { secret: pending.secret });
          break;
        }
        return showCode(answer, pending);
      }
      case 'prove':
        answer = await prove(answer);
        break;
      case 'unavailable':
        return { kind: 'problem', reason: answer.reason };
      case 'ended':
        writePending(null);
        if (answer.reason === 'removed') await forgetBrowserKeys(answer.accountId ?? null);
        return { kind: 'problem', reason: answer.reason };
      case 'done':
        writePending(null);
        return { kind: 'done', returnPath: answer.returnPath };
    }
  }
};

export const checkBrowserStep = async () => advance(await call('GET', ''));

export const cancelBrowserStep = async () => {
  writePending(null);
  await call('DELETE', '');
};

export const accountSignInUrl = async (returnPath: string) => {
  const keyIds = await browserKeyIds().catch(() => []);
  const query = new URLSearchParams({ return: returnPath });
  if (keyIds.length > 0) query.set('browser', keyIds.slice(0, 4).join(','));
  return withRuntimeBasePath(`/auth/account/start?${query.toString()}`);
};
