import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from './native.js';
import { shellOutputTime } from './lib/dispatch-results/bound-wait-reads.js';
import { createMessageId } from './lib/dispatch-results/message.js';
import { REPORT_TOOL } from './lib/openchamber-control/actions.js';
import { isSessionNotFound } from './lib/openchamber-sessions/session-metadata-store.js';
import { canonicalizeWith } from './lib/opencode/directory-canonicalization.js';
import type { createSessionActivityProbe, ActiveSessionStatuses, RunningSessionJob } from './lib/opencode/session-activity.js';
import type { createShellReader } from './lib/opencode/shell-state.js';
import { readReport } from './lib/pools/contracts.js';
import { sessionWalkParentId, type SessionWalkLink } from './lib/session-lineage.js';
import { isRecord } from './lib/shared/guards.js';
import { hasErrorMessage } from './lib/workflows/contracts.js';
import type { WorkflowAgentSessionOptions } from '../contracts/lib/workflows/agent-session.js';
import type { SyntheticMessage, TurnAddress, WorkflowTurnOutcome } from '../contracts/lib/workflows/contracts.js';
import { isObserved } from './workflow-observation.js';
import type { WorkflowSessionClient } from './lib/workflows/opencode-client.js';

const REPORT_GRACE_MS = 30_000;
const CUT_TURN_GRACE_MS = 120_000;
const SHELL_CHECK_MS = 60_000;
const MAX_LINEAGE_DEPTH = 8;

type Records = readonly unknown[];
type Report = { state: 'progress' | 'final' | 'waiting'; idleId: string | null; ids: string[] };
const latestReport = binding<(records: Records, after: string | null, tool: string) => Report | null>('workflowRun.latestReport');
const endedWaits = binding<(ids: string[], jobs: RunningSessionJob[]) => string[]>('workflowRun.endedWaits');

export const recordSchema = z.object({ id: z.string().min(1), type: z.string() });
const idleSchema = z.object({ id: z.string(), type: z.literal('idle'), time: z.object({ created: z.number() }) });
const poolSchema = z.object({ metadata: z.object({ openchamber: z.object({ poolId: z.string() }) }) });

export interface TurnHoldDependencies extends Pick<WorkflowAgentSessionOptions, 'recordOutput' | 'knownWalkLink' | 'getSessionDirectoryCanonicalizer'> {
  sharesFilesystem: () => boolean;
  activity: ReturnType<typeof createSessionActivityProbe>;
  readShell: ReturnType<typeof createShellReader>;
  postSynthetic: (sessionId: string, body: SyntheticMessage) => Promise<void>;
  released: Set<string>;
}
interface Turn {
  client: WorkflowSessionClient;
  sessionId: string;
  runId: string | undefined;
  directory: string;
  afterIdleId: string | null;
  observation: TurnAddress;
}

const reason = (error: Parameters<typeof String>[0]) => hasErrorMessage(error) ? error.message ?? error : error;
const describeJobs = (jobs: RunningSessionJob[] | null | undefined) =>
  jobs?.map(job => `Left running: ${job.command ?? job.kind} (${job.id})`);
const poolRun = (runId: string | undefined) => runId?.startsWith('pool_') === true;

async function belongsToPool({ client, sessionId, runId }: Turn) {
  if (runId) return poolRun(runId);
  try {
    return poolSchema.safeParse(await client.session.get({ sessionID: sessionId })).success;
  } catch (error) {
    return isSessionNotFound(error) ? false : null;
  }
}

async function cancelJob({ client }: Turn, post: TurnHoldDependencies['postSynthetic'], job: RunningSessionJob, noted: Set<string>, directory?: string) {
  const again = noted.has(job.id);
  const shell = directory ? { id: job.id, location: { directory } } : { id: job.id };
  if (!again) {
    noted.add(job.id);
    await post(job.sessionID, {
      id: createMessageId(Date.now()),
      text: `This squad task ended, and that stopped your background work ${job.command ? `\`${job.command}\` ` : ''}(ID: ${job.id}). Do not start it again.`,
      description: 'Background work stopped with the squad task',
      metadata: { source: 'openchamber-pool' }, delivery: 'steer', resume: false,
    }).catch(() => undefined);
  }
  try {
    await client.experimental.job.cancel({ id: job.id, quiet: true }).catch(error => {
      if (job.kind !== 'shell') throw error;
      return client.shell.remove(shell);
    });
    if (again && job.kind === 'shell') await client.shell.remove(shell);
    return true;
  } catch (error) {
    console.warn(`[workflows] could not stop background job ${job.id} of ${job.sessionID}, so its squad claim stays held:`, reason(error));
    return false;
  }
}

export function createTurnHold(deps: TurnHoldDependencies, turn: Turn) {
  const { activity, released, postSynthetic } = deps;
  const { client, sessionId, runId, directory, afterIdleId, observation } = turn;
  const { reported, parked, coordinator } = observation;
  const observed = isObserved(observation);
  let pool: boolean | null = null;
  let quiet: { key: string | null; since: number } | null = null;
  let leftRunning: string[] | undefined;
  let jobRunning = false;
  let implicit: { idleId: string | null; ids: string[] } | undefined;
  const noted = new Set<string>();
  const told = new Set<string>();
  const cancelled = new Set<string>();
  const exited = new Set<string>();
  const lost = new Map<string, RunningSessionJob>();
  const checked = new Map<string, number>();
  const homes = new Map<string, string>();
  const outputs = new Map<string, number>();

  async function isLost(job: RunningSessionJob) {
    if (lost.has(job.id) || cancelled.has(job.id)) return true;
    if (job.kind !== 'shell' || Date.now() - (checked.get(job.id) ?? -Infinity) < SHELL_CHECK_MS) return false;
    const owner = await activity.fetchSubagentLink(job.sessionID);
    if (owner === null) return false;
    const home = await canonicalizeWith(deps.getSessionDirectoryCanonicalizer?.(), directory);
    let shell: Awaited<ReturnType<typeof deps.readShell>> = 'gone';
    for (const place of new Set([owner?.directory ?? home, home])) {
      shell = await deps.readShell(job.id, place);
      if (shell === 'gone') continue;
      if (shell) homes.set(job.id, place);
      break;
    }
    if (!shell) return false;
    if (shell !== 'gone' && runId && poolRun(runId) && sessionId === job.sessionID && deps.recordOutput && deps.sharesFilesystem()) {
      const at = await shellOutputTime(shell.file);
      if (at !== undefined && outputs.get(job.id) !== at) {
        await deps.recordOutput(runId, sessionId, job.id, at).then(() => outputs.set(job.id, at), () => undefined);
      }
    }
    checked.set(job.id, Date.now());
    const stopped = shell !== 'gone' && shell.status !== 'running';
    const over = shell === 'gone' || (stopped && exited.has(job.id));
    if (stopped) exited.add(job.id);
    if (over) lost.set(job.id, job);
    return over;
  }

  async function runningJobs() {
    const jobs = await activity.fetchRunningBackgroundJobs(sessionId);
    if (!jobs?.length) return jobs;
    const over = await Promise.all(jobs.map(isLost));
    return jobs.filter((_, index) => !over[index]);
  }

  const stopJobs = (jobs: RunningSessionJob[]) => Promise.all(jobs.map(async job => {
    if (!await cancelJob(turn, postSynthetic, job, noted, homes.get(job.id))) return;
    if (job.kind === 'shell') checked.delete(job.id);
    else cancelled.add(job.id);
  }));

  async function descends(id: string) {
    let current: string | null = id;
    for (let depth = 0; current && depth < MAX_LINEAGE_DEPTH; depth += 1) {
      const known: SessionWalkLink | undefined = deps.knownWalkLink?.(current);
      current = known ? known.id : await client.session.get({ sessionID: current }).then(sessionWalkParentId, () => null);
      if (current === sessionId) return true;
    }
    return false;
  }

  function inGrace(key: string | null, grace = REPORT_GRACE_MS) {
    if (quiet?.key !== key) quiet = { key, since: Date.now() };
    return Date.now() - quiet.since < grace;
  }

  async function tellOnce(cause: string, text: string, records: Records, description = 'OpenCode restarted') {
    const id = `msg_${createHash('sha256').update(JSON.stringify([sessionId, afterIdleId, cause])).digest('hex').slice(0, 40)}`;
    if (told.has(id) || records.some(record => isRecord(record) && record.id === id)) return false;
    try {
      await postSynthetic(sessionId, { id, text, description, metadata: { source: 'openchamber-pool' }, delivery: 'steer', resume: true });
    } catch (error) {
      if (!isRecord(error) || error.status !== 409) return true;
    }
    told.add(id);
    quiet = null;
    return true;
  }

  const remindWaiter = (report: Report, ended: string[], records: Records) => {
    const what = ended.length ? `The work you waited for ended or disappeared: ${ended.join(', ')}.` : 'Nothing you started is left to wake you.';
    return tellOnce(`wait:${report.idleId}`, `${what} Check the result and report where things stand with ${REPORT_TOOL}.`, records, 'Status check');
  };
  const waitKey = (report: Report, jobs: RunningSessionJob[]) => `wait:${report.idleId}:${jobs.length === 0 ? 'idle' : 'busy'}`;

  async function holdWaiter(report: Report, jobs: RunningSessionJob[], records: Records) {
    if (implicit?.idleId !== report.idleId) implicit = { idleId: report.idleId, ids: jobs.map(job => job.id) };
    const ids = report.ids.length ? report.ids : implicit.ids;
    const ended = endedWaits(ids, jobs);
    if (!ended.length && (ids.length || jobs.length)) return null;
    return inGrace(waitKey(report, jobs)) || await remindWaiter(report, ended, records) || jobs.length > 0;
  }

  async function holdObservedWaiter(report: Report, idleId: string | null, jobs: RunningSessionJob[], records: Records) {
    const named = report.ids.map(id => id.trim());
    if (!named.length) {
      if (report.idleId !== idleId) return null;
      if (implicit?.idleId !== report.idleId) {
        if (!parked || await parked([])) return true;
        implicit = { idleId: report.idleId, ids: jobs.map(job => job.id) };
      }
    }
    const ids = named.length ? named : implicit?.ids ?? [];
    const ended = endedWaits(ids, jobs);
    if (named.length && ended.length === ids.length && await parked?.(ids)) return true;
    jobRunning = ended.length < ids.length;
    if (!ended.length && ids.length) return null;
    if (named.length && inGrace(waitKey(report, jobs))) return true;
    if (await remindWaiter(report, ended, records)) return true;
    return (!named.length && inGrace(`wait:${report.idleId}`)) || jobs.length > 0;
  }

  async function keepJobs(jobs: RunningSessionJob[] | null | undefined, stopping: boolean) {
    quiet = null;
    if (stopping) await stopJobs(jobs ?? []);
  }

  return {
    reset() { quiet = null; },
    activity: () => jobRunning ? 'job' as const : 'idle' as const,
    leftRunning: () => leftRunning,
    async stopDescendants(statuses: ActiveSessionStatuses) {
      if (!released.has(sessionId)) return;
      pool ??= await belongsToPool(turn);
      if (!pool) return;
      await stopJobs(await runningJobs() ?? []);
      await Promise.all(Object.keys(statuses).map(async id => {
        if (id === sessionId || !await descends(id)) return;
        await client.session.interrupt({ sessionID: id }).catch(error => {
          console.warn(`[workflows] could not interrupt ${id}, so the squad claim of ${sessionId} stays held:`, reason(error));
        });
      }));
    },
    async holds({ state, text }: WorkflowTurnOutcome, idleId: string | null, records: Records) {
      jobRunning = false;
      const stopping = released.has(sessionId) || state !== 'completed';
      pool ??= await belongsToPool(turn);
      if (pool === false) return false;
      const jobs = pool ? await runningJobs() : null;
      if (jobs === undefined) return false;
      const report = latestReport(records, afterIdleId, REPORT_TOOL);
      const answer = readReport(text);
      const accepted = observed && reported ? reported() : Boolean(reported?.()) || report?.state === 'final';
      const finished = stopping || accepted || (coordinator && report?.state === 'waiting')
        || (answer.success && answer.data.state !== 'waiting' && answer.data.state !== 'progress');
      if (observed && !released.has(sessionId) && (accepted || (finished && !stopping))) {
        leftRunning = describeJobs(jobs);
        return false;
      }
      if (jobs && !finished && report?.state === 'waiting') {
        const held = observed ? await holdObservedWaiter(report, idleId, jobs, records) : await holdWaiter(report, jobs, records);
        if (held !== null) return held;
      }
      if (!jobs || jobs.length > 0) {
        await keepJobs(jobs, stopping);
        return true;
      }
      if (finished) return false;
      if (inGrace(idleId)) return true;
      const baseline = records.map(record => idleSchema.safeParse(record).data).find(record => record?.id === afterIdleId);
      const mine = [...lost.values()].filter(({ startedAt }) => startedAt >= (baseline?.time.created ?? 0));
      if (!mine.length) return false;
      const commands = mine.map(({ id, command }) => `- ${command?.slice(0, 300) ?? 'command'} (ID: ${id})`).join('\n');
      return tellOnce(JSON.stringify(mine.map(({ id }) => id).sort()),
        `OpenCode restarted, and that ended your background work. Its result will not arrive:\n${commands}\nCheck what it finished and start it again if you still need it. Then send your final report with ${REPORT_TOOL}.`, records);
    },
    async cutShort(records: Records): Promise<WorkflowTurnOutcome | null> {
      const jobs = await runningJobs();
      const stopping = released.has(sessionId);
      const isFinal = () => latestReport(records, afterIdleId, REPORT_TOOL)?.state === 'final';
      const accepted = observed && !stopping && (reported ? reported() : isFinal());
      if (!accepted && (jobs === null || jobs?.length)) {
        await keepJobs(jobs, stopping);
        return null;
      }
      const rows = records.map(record => recordSchema.safeParse(record).data);
      const newest = rows.find(record => record?.type === 'assistant' || record?.type === 'idle');
      const key = `cut:${newest?.id ?? ''}`;
      if (inGrace(key, stopping ? REPORT_GRACE_MS : CUT_TURN_GRACE_MS)) return null;
      const idleId = rows.find(record => record?.type === 'idle')?.id;
      const end = (state: WorkflowTurnOutcome['state'], errorMessage: string): WorkflowTurnOutcome =>
        ({ state, text: '', errorMessage, ...(idleId && { idleId }) });
      if (accepted) return { ...end('completed', ''), leftRunning: describeJobs(jobs) };
      if (stopping) return end('cancelled', 'The worker was stopped');
      if (!observed && (reported?.() || isFinal())) return end('completed', '');
      if (await tellOnce(key,
        `OpenCode restarted in the middle of your turn. Continue from where you left off without repeating finished work. Background commands you started before the restart may have ended with it. Then send your final report with ${REPORT_TOOL}.`, records)) return null;
      return end('error', 'OpenCode restarted in the middle of the worker\'s turn, and the worker did not continue. What should it do next?');
    },
  };
}
