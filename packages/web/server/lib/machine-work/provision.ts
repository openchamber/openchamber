import { z } from 'zod';

import type { JsonObject } from '../shared/json-values.js';

const ACCOUNT = '/api/openchamber-account';
const CONSENT = '/api/openchamber/node/account-consent/request';

export type ProvisionCall = (method: 'GET' | 'POST' | 'DELETE', path: string, body?: JsonObject) => Promise<{ status: number; body: unknown }>;

const signInSchema = z.object({
  userCode: z.string(),
  verificationUri: z.string(),
  verificationUriComplete: z.string().nullable(),
  expiresAt: z.number(),
  state: z.enum(['waiting', 'denied', 'expired', 'failed']),
});
const accountStatusSchema = z.union([
  z.object({ available: z.literal(false), reason: z.string() }),
  z.object({
    available: z.literal(true),
    accounts: z.array(z.object({ id: z.string(), email: z.string() }).passthrough()),
    signIn: signInSchema.nullable(),
    reachable: z.boolean(),
  }).passthrough(),
]);
const keysSchema = z.object({
  accounts: z.array(z.object({
    accountId: z.string(),
    keys: z.string(),
    syncs: z.boolean(),
    enrolment: z.object({ code: z.string(), expiresAt: z.number(), link: z.string(), check: z.string().nullable().catch(null), match: z.string().nullable(), matchConfirmed: z.boolean() }).nullable(),
    enrolmentEnded: z.string().nullable(),
    error: z.string().nullable(),
  }).passthrough()),
});
const namespaceSchema = z.object({ state: z.string(), lastSyncedAt: z.number().nullable(), deferred: z.array(z.unknown()), skipped: z.array(z.unknown()) }).passthrough();
const syncSchema = z.object({
  configured: z.boolean(),
  policy: z.object({ accountSync: z.boolean(), accountSyncSecrets: z.boolean() }),
  kinds: z.record(z.string(), z.object({ enabled: z.boolean() })),
  status: z.object({ namespaces: z.record(z.string(), namespaceSchema) }).nullable(),
});
const loginSchema = z.object({ provider: z.string(), account: z.string(), label: z.string(), instance: z.string().nullable() });
const signInsSchema = z.object({ logins: z.array(loginSchema) });
const consentSchema = z.object({
  consent: z.object({ state: z.enum(['not-needed', 'pending', 'allowed', 'declined', 'expired']), expiresAt: z.number().nullable() }).nullable(),
});
const errorFieldsSchema = z.object({
  code: z.string().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  message: z.string().optional().catch(undefined),
});

type ErrorFields = z.infer<typeof errorFieldsSchema>;

export type ProvisionLogin = z.infer<typeof loginSchema>;

export type ProvisionProgress =
  | { step: 'consent' }
  | { step: 'consented' }
  | { step: 'sign-in'; userCode: string; verificationUri: string; verificationUriComplete: string | null; expiresAt: number }
  | { step: 'signed-in'; accountId: string; email: string }
  | { step: 'storage-not-set-up' }
  | { step: 'enrolment'; code: string; link: string; check: string | null; expiresAt: number; match: string | null }
  | { step: 'keys-ready' }
  | { step: 'syncing'; waiting: string[] }
  | { step: 'synced'; kinds: string[]; held: number }
  | { step: 'done'; accountId: string; email: string; logins: ProvisionLogin[]; syncOff: boolean };

export type ProvisionErrorCode =
  | 'accounts_unavailable' | 'enterprise_mode' | 'unreachable' | 'sign_in_ended' | 'other_account_syncs' | 'other_account'
  | 'enrolment_ended' | 'keys_broken' | 'sync_failed' | 'cancelled' | 'request_failed'
  | 'consent_declined' | 'consent_timeout' | 'consent_required' | 'needs_update';

export class ProvisionError extends Error {
  readonly code: ProvisionErrorCode;

  constructor(code: ProvisionErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const KEYS_BROKEN = new Map([
  ['keys-unreadable', 'This machine cannot read its account keys. Sign out of the account here and run this again.'],
  ['revoked', 'This machine was removed from the account. Sign out here and run this again.'],
  ['fork-detected', 'The account storage history does not match what this machine saw. Sign out here and run this again.'],
  ['incarnation-changed', 'The account storage was reset on the website. Join it again from the Account page.'],
  ['unsupported-format', 'This OpenChamber is too old for the account storage. Update it and run this again.'],
]);
const SYNC_SETTLED = new Set(['idle', 'conflict', 'needs-confirmation', 'error']);
const SYNC_NOT_HERE = new Set(['disabled', 'blocked-by-policy', 'retired', 'needs-update']);

export interface ProvisionOptions {
  call: ProvisionCall;
  onProgress: (progress: ProvisionProgress) => void;
  consent?: { email: string | null };
  invitationFor?: (accountId: string) => Promise<string | null>;
  acceptAccount?: (accountId: string) => boolean;
  confirmMatch?: (match: string) => Promise<void>;
  firstSync?: 'account' | 'local';
  signal?: AbortSignal;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export async function provisionWithAccount({ call, onProgress, consent, invitationFor, acceptAccount, confirmMatch, firstSync = 'account', signal, pollMs = 1500, sleep = defaultSleep }: ProvisionOptions) {
  const checkCancelled = () => {
    if (signal?.aborted) throw new ProvisionError('cancelled', 'Cancelled');
  };
  const read = async <Parsed,>(schema: z.ZodType<Parsed>, method: 'GET' | 'POST' | 'DELETE', path: string, body?: JsonObject, whenMissing?: ProvisionError): Promise<Parsed> => {
    checkCancelled();
    const answer = await call(method, path, body);
    const fields = errorFieldsSchema.safeParse(answer.body).data;
    if (answer.status === 403 && fields?.code === 'enterprise_mode') throw new ProvisionError('enterprise_mode', 'Enterprise mode turns accounts off on this machine.');
    if (answer.status === 404 && fields?.code === 'not_launched') throw new ProvisionError('accounts_unavailable', 'This OpenChamber has no account service. Start it with OPENCHAMBER_ACCOUNT_API_URL set.');
    if (answer.status === 404 && whenMissing) throw whenMissing;
    if (answer.status === 502 && fields?.code === 'unreachable') throw new ProvisionError('unreachable', 'The account service could not be reached from this machine.');
    if (answer.status === 403 && fields?.code === 'consent_required') throw new ProvisionError('consent_required', 'Nobody on that computer allowed setting it up with this account. Start again and choose Allow there.');
    if (answer.status < 200 || answer.status >= 300) throw new ProvisionError('request_failed', `${method} ${path} answered ${answer.status}${errorText(fields)}`);
    const parsed = schema.safeParse(answer.body);
    if (!parsed.success) throw new ProvisionError('request_failed', `${method} ${path} gave an answer this version does not read`);
    return parsed.data;
  };
  const wait = async () => {
    checkCancelled();
    await sleep(pollMs);
  };

  if (consent) await obtainConsent(consent.email);
  const account = await signIn();
  if (acceptAccount && !acceptAccount(account.id)) {
    throw new ProvisionError('other_account', `This machine is signed in to ${account.email}, another account than this computer's.`);
  }
  onProgress({ step: 'signed-in', accountId: account.id, email: account.email });
  const syncsHere = await enrol(account.id);
  if (!syncsHere) {
    onProgress({ step: 'done', accountId: account.id, email: account.email, logins: [], syncOff: true });
    return { accountId: account.id, email: account.email, logins: [], syncOff: true };
  }
  onProgress({ step: 'keys-ready' });
  const syncOff = await settleSync();
  const logins = syncOff ? [] : (await read(signInsSchema, 'GET', `${ACCOUNT}/sign-ins`)).logins;
  onProgress({ step: 'done', accountId: account.id, email: account.email, logins, syncOff });
  return { accountId: account.id, email: account.email, logins, syncOff };

  async function obtainConsent(email: string | null) {
    const needsUpdate = new ProvisionError('needs_update', 'OpenChamber on that computer is too old to ask for permission there. Update it and start again.');
    let answer = await read(consentSchema, 'GET', CONSENT, undefined, needsUpdate);
    if (!answer.consent || answer.consent.state === 'declined' || answer.consent.state === 'expired') {
      answer = await read(consentSchema, 'POST', CONSENT, { email }, needsUpdate);
    }
    let asked = false;
    for (;;) {
      const state = answer.consent?.state ?? null;
      if (state === 'not-needed' || state === 'allowed') {
        if (asked) onProgress({ step: 'consented' });
        return;
      }
      if (state === 'declined') throw new ProvisionError('consent_declined', 'The setup was declined on that computer.');
      if (state === 'expired') throw new ProvisionError('consent_timeout', 'Nobody answered on that computer within 10 minutes.');
      if (state === null) throw new ProvisionError('consent_required', 'That computer no longer has this request. Start again and choose Allow there.');
      if (!asked) onProgress({ step: 'consent' });
      asked = true;
      await wait();
      answer = await read(consentSchema, 'GET', CONSENT);
    }
  }

  async function signIn() {
    let started = false;
    let shown: string | null = null;
    for (;;) {
      const status = await read(accountStatusSchema, 'GET', `${ACCOUNT}/status`);
      if (!status.available) {
        throw status.reason === 'enterprise_mode'
          ? new ProvisionError('enterprise_mode', 'Enterprise mode turns accounts off on this machine.')
          : new ProvisionError('accounts_unavailable', 'This OpenChamber has no account service. Start it with OPENCHAMBER_ACCOUNT_API_URL set.');
      }
      const signedIn = status.accounts[0];
      if (signedIn) return signedIn;
      const flow = status.signIn;
      if (flow?.state === 'waiting') {
        if (shown !== flow.userCode) {
          shown = flow.userCode;
          onProgress({ step: 'sign-in', userCode: flow.userCode, verificationUri: flow.verificationUri, verificationUriComplete: flow.verificationUriComplete, expiresAt: flow.expiresAt });
        }
      } else if (started && flow) {
        throw new ProvisionError('sign_in_ended', flow.state === 'denied' ? 'The sign-in was declined.' : flow.state === 'expired' ? 'The sign-in code expired before it was approved.' : 'The sign-in failed.');
      } else {
        await read(z.unknown(), 'POST', `${ACCOUNT}/sign-in`, {});
        started = true;
        continue;
      }
      await wait();
    }
  }

  async function enrol(accountId: string): Promise<boolean> {
    let requested = false;
    let shownCode: string | null = null;
    let shownMatch: string | null = null;
    let toldNoStorage = false;
    let refreshedAt = 0;
    for (;;) {
      const entry = (await read(keysSchema, 'GET', `${ACCOUNT}/keys`)).accounts.find((candidate) => candidate.accountId === accountId);
      if (entry && !entry.syncs) throw new ProvisionError('other_account_syncs', 'Another account already syncs on this machine.');
      const state = entry?.keys ?? 'checking';
      if (state === 'ready') return true;
      const broken = KEYS_BROKEN.get(state);
      if (broken) throw new ProvisionError('keys_broken', broken);
      if (requested && entry?.enrolmentEnded && state === 'needs-enrolment') {
        throw new ProvisionError('enrolment_ended', entry.enrolmentEnded === 'denied' ? 'The request to join the account storage was declined on the other device. Start the setup again to try once more.' : `The request to join the account storage ended (${entry.enrolmentEnded}).`);
      }
      if (state === 'needs-setup') {
        if (!toldNoStorage) onProgress({ step: 'storage-not-set-up' });
        toldNoStorage = true;
        if (Date.now() - refreshedAt > 10_000) {
          refreshedAt = Date.now();
          await read(z.unknown(), 'POST', `${ACCOUNT}/keys/refresh`, {});
        }
      } else if (state === 'needs-enrolment' && !requested) {
        const code = invitationFor ? await invitationFor(accountId) : null;
        await read(z.unknown(), 'POST', `${ACCOUNT}/accounts/${encodeURIComponent(accountId)}/keys/enrol`, code ? { code } : {});
        requested = true;
        continue;
      } else if (state === 'waiting-approval' && entry?.enrolment) {
        const { enrolment } = entry;
        if (shownCode !== enrolment.code || shownMatch !== enrolment.match) {
          shownCode = enrolment.code;
          shownMatch = enrolment.match;
          onProgress({ step: 'enrolment', code: enrolment.code, link: enrolment.link, check: enrolment.check, expiresAt: enrolment.expiresAt, match: enrolment.match });
        }
        if (enrolment.match && !enrolment.matchConfirmed && confirmMatch) {
          await confirmMatch(enrolment.match);
          await read(z.unknown(), 'POST', `${ACCOUNT}/accounts/${encodeURIComponent(accountId)}/keys/enrol/match-seen`, {});
          continue;
        }
      }
      await wait();
    }
  }

  async function settleSync(): Promise<boolean> {
    let chose = false;
    let kicked = false;
    let lastWaiting = '';
    for (;;) {
      const sync = await read(syncSchema, 'GET', `${ACCOUNT}/sync/status`);
      if (!sync.policy.accountSync) return true;
      if (sync.configured && sync.status) {
        const enabled = Object.entries(sync.status.namespaces).filter(([namespace]) => sync.kinds[namespace]?.enabled !== false);
        if (!chose && enabled.some(([, status]) => status.state === 'needs-choice')) {
          await read(z.unknown(), 'POST', `${ACCOUNT}/sync/first-sync`, { choice: firstSync });
          chose = true;
          continue;
        }
        if (!kicked) {
          kicked = true;
          void call('POST', `${ACCOUNT}/sync/now`, {}).catch(() => undefined);
        }
        const failed = enabled.find(([, status]) => status.state === 'error');
        if (failed && failed[1].lastSyncedAt === null) throw new ProvisionError('sync_failed', `Syncing ${failed[0]} failed: ${errorText(errorFieldsSchema.safeParse(failed[1].error).data)}`);
        const waiting = enabled.filter(([, status]) => !SYNC_NOT_HERE.has(status.state) && !(SYNC_SETTLED.has(status.state) && status.lastSyncedAt !== null)).map(([namespace]) => namespace);
        if (waiting.length === 0) {
          onProgress({ step: 'synced', kinds: enabled.filter(([, status]) => !SYNC_NOT_HERE.has(status.state)).map(([namespace]) => namespace), held: enabled.reduce((total, [, status]) => total + status.deferred.length, 0) });
          return false;
        }
        const key = waiting.join(',');
        if (key !== lastWaiting) {
          lastWaiting = key;
          onProgress({ step: 'syncing', waiting });
        }
      }
      await wait();
    }
  }
}

function errorText(fields: ErrorFields | undefined) {
  if (fields?.error !== undefined) return `: ${fields.error}`;
  if (fields?.message !== undefined) return `: ${fields.message}`;
  return '';
}
