import { provisionWithAccount, ProvisionError, type ProvisionCall, type ProvisionLogin, type ProvisionProgress } from './provision.js';

export type ProvisionJobState = 'running' | 'done' | 'failed' | 'cancelled';

export interface ProvisionJob {
  nodeId: string;
  state: ProvisionJobState;
  awaitingConsent: boolean;
  signIn: Extract<ProvisionProgress, { step: 'sign-in' }> | null;
  account: { accountId: string; email: string } | null;
  storageNotSetUp: boolean;
  enrolment: Extract<ProvisionProgress, { step: 'enrolment' }> | null;
  invited: boolean;
  awaitingMatch: boolean;
  keysReady: boolean;
  syncing: string[] | null;
  synced: { kinds: number; held: number } | null;
  logins: ProvisionLogin[];
  syncOff: boolean;
  error: { code: string; message: string } | null;
  startedAt: number;
}

export interface ProvisionJobsDependencies {
  callNode: (nodeId: string) => ProvisionCall;
  invitationFor: (accountId: string) => Promise<string | null>;
  ownAccountIds: () => string[];
  accountEmail: () => string | null;
  now?: () => number;
  logger?: Pick<Console, 'warn'>;
}

interface JobEntry {
  job: ProvisionJob;
  controller: AbortController;
  matchSeen: (() => void) | null;
  finishedAt: number | null;
}

const FINISHED_KEEP_MS = 10 * 60_000;
const CONSENT_REQUEST = '/api/openchamber/node/account-consent/request';

export function createProvisionJobs({ callNode, invitationFor, ownAccountIds, accountEmail, now = Date.now, logger = console }: ProvisionJobsDependencies) {
  const jobs = new Map<string, JobEntry>();

  const prune = () => {
    for (const [nodeId, entry] of jobs) {
      if (entry.finishedAt !== null && now() - entry.finishedAt > FINISHED_KEEP_MS) jobs.delete(nodeId);
    }
  };

  const start = (nodeId: string): ProvisionJob => {
    prune();
    const existing = jobs.get(nodeId);
    if (existing?.job.state === 'running') return existing.job;
    const job: ProvisionJob = {
      nodeId, state: 'running', awaitingConsent: false, signIn: null, account: null, storageNotSetUp: false, enrolment: null, invited: false, awaitingMatch: false,
      keysReady: false, syncing: null, synced: null, logins: [], syncOff: false, error: null, startedAt: now(),
    };
    const controller = new AbortController();
    const entry: JobEntry = { job, controller, matchSeen: null, finishedAt: null };
    jobs.set(nodeId, entry);
    const apply = (progress: ProvisionProgress) => {
      switch (progress.step) {
        case 'consent': job.awaitingConsent = true; break;
        case 'consented': job.awaitingConsent = false; break;
        case 'sign-in': job.signIn = progress; break;
        case 'signed-in':
          job.signIn = null;
          job.account = { accountId: progress.accountId, email: progress.email };
          break;
        case 'storage-not-set-up': job.storageNotSetUp = true; break;
        case 'enrolment': job.enrolment = progress; break;
        case 'keys-ready':
          job.storageNotSetUp = false;
          job.enrolment = null;
          job.keysReady = true;
          break;
        case 'syncing': job.syncing = progress.waiting; break;
        case 'synced':
          job.syncing = null;
          job.synced = { kinds: progress.kinds.length, held: progress.held };
          break;
        case 'done':
          job.logins = progress.logins;
          job.syncOff = progress.syncOff;
          break;
      }
    };
    void provisionWithAccount({
      call: callNode(nodeId),
      onProgress: apply,
      consent: { email: accountEmail() },
      acceptAccount: (accountId) => ownAccountIds().length === 0 || ownAccountIds().includes(accountId),
      invitationFor: async (accountId) => {
        const code = await invitationFor(accountId).catch((error) => {
          logger.warn(`[machine-work] no invitation for ${nodeId}: ${error instanceof Error ? error.message : error}`);
          return null;
        });
        job.invited = code !== null;
        return code;
      },
      confirmMatch: (match) => new Promise<void>((resolve, reject) => {
        if (controller.signal.aborted) {
          reject(new ProvisionError('cancelled', 'Cancelled'));
          return;
        }
        job.awaitingMatch = true;
        entry.matchSeen = () => {
          job.awaitingMatch = false;
          entry.matchSeen = null;
          resolve();
        };
        controller.signal.addEventListener('abort', () => reject(new ProvisionError('cancelled', `Cancelled while waiting for ${match}`)), { once: true });
      }),
      signal: controller.signal,
      sleep: (ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref?.(); }),
    }).then(() => {
      job.state = 'done';
    }, (error) => {
      job.state = controller.signal.aborted ? 'cancelled' : 'failed';
      job.awaitingConsent = false;
      job.error = error instanceof ProvisionError
        ? { code: error.code, message: error.message }
        : { code: 'request_failed', message: error instanceof Error ? error.message : String(error) };
    }).finally(() => { entry.finishedAt = now(); });
    return job;
  };

  const cancel = (nodeId: string) => {
    const entry = jobs.get(nodeId);
    if (!entry || entry.job.state !== 'running') return entry?.job ?? null;
    entry.controller.abort();
    if (entry.job.awaitingConsent) {
      void callNode(nodeId)('DELETE', CONSENT_REQUEST).catch(() => undefined);
      return entry.job;
    }
    void callNode(nodeId)('DELETE', '/api/openchamber-account/sign-in').catch(() => undefined);
    const accountId = entry.job.account?.accountId;
    if (accountId && entry.job.enrolment) {
      void callNode(nodeId)('DELETE', `/api/openchamber-account/accounts/${encodeURIComponent(accountId)}/keys/enrol`).catch(() => undefined);
    }
    return entry.job;
  };

  return {
    start,
    cancel,
    get: (nodeId: string) => jobs.get(nodeId)?.job ?? null,
    matchSeen: (nodeId: string) => {
      const entry = jobs.get(nodeId);
      entry?.matchSeen?.();
      return entry?.job ?? null;
    },
    forget: (nodeId: string) => { cancel(nodeId); jobs.delete(nodeId); },
    close: () => { for (const nodeId of jobs.keys()) cancel(nodeId); },
  };
}

export type ProvisionJobs = ReturnType<typeof createProvisionJobs>;
