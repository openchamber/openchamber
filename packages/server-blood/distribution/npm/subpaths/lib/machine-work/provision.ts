import { z } from 'zod';
import { binding } from '../../native.js';
import type { JsonObject } from '../shared/json-values.js';
import type * as API from '../../../contracts/lib/machine-work/provision.js';
export type { ProvisionCall, ProvisionErrorCode, ProvisionLogin, ProvisionOptions, ProvisionProgress } from '../../../contracts/lib/machine-work/provision.js';

type Refusal = [code: API.ProvisionErrorCode, message: string];
type Method = Parameters<API.ProvisionCall>[0];
const text = z.string();
const stamp = z.number().nullable();
const field = text.optional().catch(undefined);
const problem = z.object({ code: field, error: field, message: field });
const flow = z.object({
  userCode: text, verificationUri: text, verificationUriComplete: text.nullable(), expiresAt: z.number(),
  state: z.enum(['waiting', 'denied', 'expired', 'failed']),
});
const account = z.object({ id: text, email: text });
const accountStatus = z.union([
  z.object({ available: z.literal(false), reason: text }),
  z.object({ available: z.literal(true), accounts: z.array(account), signIn: flow.nullable(), reachable: z.boolean() }),
]);
const keyState = z.object({
  accountId: text, keys: text, syncs: z.boolean(), enrolmentEnded: text.nullable(), error: text.nullable(),
  enrolment: z.object({
    code: text, expiresAt: z.number(), link: text, check: text.nullable().catch(null), match: text.nullable(), matchConfirmed: z.boolean(),
  }).nullable(),
});
const keyList = z.object({ accounts: z.array(keyState) });
const syncStatus = z.object({
  configured: z.boolean(), policy: z.object({ accountSync: z.boolean(), accountSyncSecrets: z.boolean() }),
  kinds: z.record(text, z.object({ enabled: z.boolean() })),
  status: z.object({ namespaces: z.record(text, z.looseObject({
    state: text, lastSyncedAt: stamp, deferred: z.array(z.unknown()), skipped: z.array(z.unknown()),
  })) }).nullable(),
});
const signIns = z.object({ logins: z.array(z.object({ provider: text, account: text, label: text, instance: text.nullable() })) });
const consentState = z.enum(['not-needed', 'pending', 'allowed', 'declined', 'expired']);
const consentAnswer = z.object({ consent: z.object({ state: consentState, expiresAt: stamp }).nullable() });

type KeyStep = 'ready' | 'wait' | 'setup' | 'join' | 'approval';
type Sync = { choose: boolean; failure: Refusal | null; waiting: string[]; kinds: string[]; held: number };
const answerRefusal = binding<(method: Method, path: string, status: number, fields: z.output<typeof problem> | undefined,
  recent: boolean) => Refusal | null>('machineWork.provisionRefusal');
const consentRefusal = binding<(state?: z.output<typeof consentState>) => Refusal | null>('machineWork.consentRefusal');
const signInRefusal = binding<(status: z.output<typeof accountStatus>, started: boolean) => Refusal | null>('machineWork.signInRefusal');
const keysStep = binding<(entry: z.output<typeof keyState> | undefined, asked: boolean) => KeyStep | Refusal>('machineWork.keysStep');
const syncPlan = binding<(sync: z.output<typeof syncStatus>) => Sync>('machineWork.syncPlan');

const base = '/api/openchamber-account';
const consentRoute = '/api/openchamber/node/account-consent/request';
export class ProvisionError extends Error {
  constructor(readonly code: API.ProvisionErrorCode, message: string) { super(message); }
}
function accept(refusal: Refusal | null) {
  if (refusal) throw new ProvisionError(refusal[0], refusal[1]);
}

export const provisionWithAccount: typeof API.provisionWithAccount = async ({
  call, onProgress, consent, invitationFor, acceptAccount, confirmMatch, firstSync = 'account', signal, pollMs = 1500,
  sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); }),
}) => {
  function checkCancelled() {
    if (signal?.aborted) throw new ProvisionError('cancelled', 'Cancelled');
  }
  async function ask<T>(schema: z.ZodType<T>, method: Method, path: string, body?: JsonObject, recent = false) {
    checkCancelled();
    const answer = await call(method, path, body);
    accept(answerRefusal(method, path, answer.status, problem.safeParse(answer.body).data, recent));
    const parsed = schema.safeParse(answer.body);
    if (parsed.success) return parsed.data;
    throw new ProvisionError('request_failed', `${method} ${path} gave an answer this version does not read`);
  }
  const tell = (path: string, body: JsonObject = {}) => ask(z.unknown(), 'POST', path, body);
  async function pause() {
    checkCancelled();
    await sleep(pollMs);
  }

  async function obtainConsent(email: string | null) {
    let { consent: current } = await ask(consentAnswer, 'GET', consentRoute, undefined, true);
    if (!current || current.state === 'declined' || current.state === 'expired') {
      ({ consent: current } = await ask(consentAnswer, 'POST', consentRoute, { email }, true));
    }
    for (let asked = false; ; asked = true) {
      if (current?.state === 'allowed' || current?.state === 'not-needed') {
        if (asked) onProgress({ step: 'consented' });
        return;
      }
      accept(consentRefusal(current?.state));
      if (!asked) onProgress({ step: 'consent' });
      await pause();
      ({ consent: current } = await ask(consentAnswer, 'GET', consentRoute));
    }
  }
  async function signIn() {
    let started = false;
    let shown: string | undefined;
    for (;;) {
      const status = await ask(accountStatus, 'GET', `${base}/status`);
      const known = status.available ? status.accounts[0] : undefined;
      if (known) return known;
      accept(signInRefusal(status, started));
      const pending = status.available ? status.signIn : null;
      if (pending?.state === 'waiting') {
        const { userCode, verificationUri, verificationUriComplete, expiresAt } = pending;
        if (shown !== userCode) onProgress({ step: 'sign-in', userCode, verificationUri, verificationUriComplete, expiresAt });
        shown = userCode;
        await pause();
      } else {
        await tell(`${base}/sign-in`);
        started = true;
      }
    }
  }
  async function joinStorage(accountId: string) {
    const route = `${base}/accounts/${encodeURIComponent(accountId)}/keys/enrol`;
    let asked = false, warned = false, refreshed = 0;
    let shown: { code: string; match: string | null } | undefined;
    for (;;) {
      const { accounts } = await ask(keyList, 'GET', `${base}/keys`);
      const entry = accounts.find(item => item.accountId === accountId);
      const step = keysStep(entry, asked);
      if (Array.isArray(step)) throw new ProvisionError(step[0], step[1]);
      if (step === 'ready') return;
      if (step === 'join') {
        const code = await invitationFor?.(accountId);
        await tell(route, code ? { code } : {});
        asked = true;
        continue;
      }
      if (step === 'setup') {
        if (!warned) onProgress({ step: 'storage-not-set-up' });
        warned = true;
        if (Date.now() - refreshed > 10000) {
          refreshed = Date.now();
          await tell(`${base}/keys/refresh`);
        }
      }
      if (step === 'approval' && entry?.enrolment) {
        const { code, link, check, expiresAt, match, matchConfirmed } = entry.enrolment;
        if (shown?.code !== code || shown.match !== match) {
          shown = { code, match };
          onProgress({ step: 'enrolment', code, link, check, expiresAt, match });
        }
        if (match && !matchConfirmed && confirmMatch) {
          await confirmMatch(match);
          await tell(`${route}/match-seen`);
          continue;
        }
      }
      await pause();
    }
  }
  async function settleSync() {
    let chosen = false, started = false, shown = '';
    for (;;) {
      const sync = await ask(syncStatus, 'GET', `${base}/sync/status`);
      if (!sync.policy.accountSync) return true;
      if (sync.configured && sync.status) {
        const { choose, failure, waiting, kinds, held } = syncPlan(sync);
        if (choose && !chosen) {
          await tell(`${base}/sync/first-sync`, { choice: firstSync });
          chosen = true;
          continue;
        }
        if (!started) void call('POST', `${base}/sync/now`, {}).catch(() => undefined);
        started = true;
        accept(failure);
        if (!waiting.length) {
          onProgress({ step: 'synced', kinds, held });
          return false;
        }
        const names = waiting.join(',');
        if (names !== shown) onProgress({ step: 'syncing', waiting });
        shown = names;
      }
      await pause();
    }
  }

  if (consent) await obtainConsent(consent.email);
  const { id: accountId, email } = await signIn();
  if (acceptAccount && !acceptAccount(accountId)) {
    throw new ProvisionError('other_account', `This machine is signed in to ${email}, another account than this computer's.`);
  }
  onProgress({ step: 'signed-in', accountId, email });
  await joinStorage(accountId);
  onProgress({ step: 'keys-ready' });
  const syncOff = await settleSync();
  const { logins } = syncOff ? { logins: [] } : await ask(signIns, 'GET', `${base}/sign-ins`);
  onProgress({ step: 'done', accountId, email, logins, syncOff });
  return { accountId, email, logins, syncOff };
};
