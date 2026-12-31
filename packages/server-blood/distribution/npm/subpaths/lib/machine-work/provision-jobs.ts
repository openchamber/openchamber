import { binding } from '../../native.js';
import { failureMessage } from '../nodes/errors.js';
import { ProvisionError, provisionWithAccount } from './provision.js';
import type { ProvisionProgress } from '../../../contracts/lib/machine-work/provision.js';
import type * as API from '../../../contracts/lib/machine-work/provision-jobs.js';
export type { ProvisionJob, ProvisionJobs, ProvisionJobsDependencies, ProvisionJobState } from '../../../contracts/lib/machine-work/provision-jobs.js';

type Entry = { job: API.ProvisionJob; controller: AbortController; matchSeen?: (() => void) | undefined; finishedAt?: number };
const fold = binding<(job: API.ProvisionJob, progress: ProvisionProgress) => void>('machineWork.provisionProgress');

export const createProvisionJobs: typeof API.createProvisionJobs = ({
  callNode, invitationFor, ownAccountIds, accountEmail, now = Date.now, logger = console,
}) => {
  const jobs = new Map<string, Entry>();
  const jobOf = (node: string) => jobs.get(node)?.job ?? null;
  function confirm(entry: Entry, match: string) {
    const { job, controller: { signal } } = entry;
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(new ProvisionError('cancelled', 'Cancelled'));
      signal.addEventListener('abort', () => reject(new ProvisionError('cancelled', `Cancelled while waiting for ${match}`)), { once: true });
      job.awaitingMatch = true;
      entry.matchSeen = () => {
        job.awaitingMatch = false;
        entry.matchSeen = undefined;
        resolve();
      };
    });
  }
  async function run(nodeId: string, entry: Entry) {
    const { job, controller: { signal } } = entry;
    try {
      await provisionWithAccount({
        call: callNode(nodeId), onProgress: progress => fold(job, progress), consent: { email: accountEmail() }, signal,
        acceptAccount(id) {
          const own = ownAccountIds();
          return !own.length || own.includes(id);
        },
        async invitationFor(id) {
          const code = await invitationFor(id).catch(error => {
            logger.warn(`[machine-work] no invitation for ${nodeId}: ${failureMessage(error)}`);
            return null;
          });
          job.invited = code !== null;
          return code;
        },
        confirmMatch: match => confirm(entry, match),
        sleep: ms => new Promise(resolve => { setTimeout(resolve, ms).unref(); }),
      });
      job.state = 'done';
    } catch (error) {
      job.state = signal.aborted ? 'cancelled' : 'failed';
      job.awaitingConsent = false;
      job.error = { code: error instanceof ProvisionError ? error.code : 'request_failed', message: failureMessage(error) };
    }
    entry.finishedAt = now();
  }
  function cancel(nodeId: string) {
    const entry = jobs.get(nodeId);
    if (entry?.job.state !== 'running') return entry?.job ?? null;
    const { job, controller } = entry;
    const withdraw = (path: string) => { void callNode(nodeId)('DELETE', path).catch(() => undefined); };
    controller.abort();
    if (job.awaitingConsent) withdraw('/api/openchamber/node/account-consent/request');
    else {
      withdraw('/api/openchamber-account/sign-in');
      if (job.account?.accountId && job.enrolment) {
        withdraw(`/api/openchamber-account/accounts/${encodeURIComponent(job.account.accountId)}/keys/enrol`);
      }
    }
    return job;
  }
  return {
    start(nodeId) {
      for (const [id, { finishedAt }] of jobs) if (finishedAt !== undefined && now() - finishedAt > 600000) jobs.delete(id);
      const existing = jobOf(nodeId);
      if (existing?.state === 'running') return existing;
      const job: API.ProvisionJob = {
        nodeId, state: 'running', awaitingConsent: false, signIn: null, account: null, storageNotSetUp: false, enrolment: null,
        invited: false, awaitingMatch: false, keysReady: false, syncing: null, synced: null, logins: [], syncOff: false,
        error: null, startedAt: now(),
      };
      const entry: Entry = { job, controller: new AbortController() };
      jobs.set(nodeId, entry);
      void run(nodeId, entry);
      return job;
    },
    cancel,
    get: jobOf,
    matchSeen(nodeId) {
      jobs.get(nodeId)?.matchSeen?.();
      return jobOf(nodeId);
    },
    forget(nodeId) {
      cancel(nodeId);
      jobs.delete(nodeId);
    },
    close() { for (const nodeId of jobs.keys()) cancel(nodeId); },
  };
};
