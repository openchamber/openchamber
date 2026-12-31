import { createHash } from 'node:crypto';

import { OpenCode } from '@opencode/client';
import { z } from 'zod';

import { readDispatchOutcome, realIdleId, withOlderRecords } from '../dispatch-results/turns.js';
import { reportContext } from '../dispatch-results/context.js';
import { shellOutputTime } from '../dispatch-results/bound-wait-reads.js';
import type { DispatchOutcome, DispatchResultsOptions } from '../dispatch-results/runtime.js';
import { createMessageId } from '../dispatch-results/message.js';
import { REPORT_TOOL, WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { OPERATOR_CHILD_NOTE_SOURCE, remoteChildPlaceNote } from '../openchamber-sessions/create-session.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { createSessionMetadataStore, MetadataDecider } from '../openchamber-sessions/session-metadata-store.js';
import { canonicalizeWith } from '../opencode/directory-canonicalization.js';
import type { SessionDirectoryCanonicalizer } from '../opencode/directory-canonicalization.js';
import { actionMatches } from '../opencode/permission-rules.js';
import { LOCATION_PLUGINS_NOT_READY, waitForLocationPlugins } from '../opencode/location-plugins.js';
import { workerPermissions, workerTools } from '../pools/worker-policy.js';
import { readReport } from '../pools/contracts.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { RESTART_RESUME_GRACE_MS } from '../opencode/session-runtime.js';
import { createShellReader } from '../opencode/shell-state.js';
import type { ActiveSessionStatuses, RunningSessionJob, SessionActivityOptions } from '../opencode/session-activity.js';
import { isRecord, isString } from '../shared/guards.js';
import { sessionWalkParentId, type SessionWalkLink } from '../session-lineage.js';
import { hasErrorMessage } from './contracts.js';
import type { PromptAdmission, SyntheticMessage, TurnAddress, WorkflowRuntimeOptions, WorkflowTurnOutcome } from './contracts.js';
import type { WorkflowClientFactory, WorkflowSessionClient, WorkflowSessionRequest } from './opencode-client.js';

const POLL_MS = 5_000;
const RECORD_PAGE_LIMIT = 50;
const REPORT_GRACE_MS = 30_000;
const SHELL_CHECK_MS = 60_000;
const CUT_TURN_GRACE_MS = 2 * RESTART_RESUME_GRACE_MS;
const MAX_LINEAGE_DEPTH = 8;

const latestReport = (records: unknown[], afterIdleId: string | null) => {
  let reportIdleId: string | null = null;
  for (const record of records) {
    if (!isRecord(record)) continue;
    if (record.id === afterIdleId) break;
    if (record.type === 'idle') reportIdleId = recordSchema.safeParse(record).data?.id ?? null;
    if (record.type !== 'assistant' || !Array.isArray(record.content)) continue;
    for (const part of record.content.toReversed()) {
      if (!isRecord(part) || part.type !== 'tool' || part.name !== REPORT_TOOL || !isRecord(part.state)) continue;
      const { status, metadata, input } = part.state;
      if (status !== 'completed' || !isRecord(metadata) || !isRecord(metadata.openchamber) || metadata.openchamber.ok !== true || !isRecord(input)) continue;
      const parameters = isRecord(input.parameters) ? input.parameters : input;
      if (parameters.state === 'progress') return { state: 'progress' as const };
      if (parameters.state !== 'waiting') return { state: 'final' as const };
      return { state: 'waiting' as const, idleId: reportIdleId, ids: z.array(z.string().trim()).safeParse(parameters.waitingOn).data ?? [] };
    }
  }
  return null;
};

const isUnfinishedTurn = (records: unknown[]) => {
  const last = records.find((record) => isRecord(record) && (record.type === 'idle' || record.type === 'assistant'));
  return !isRecord(last) || last.type === 'assistant';
};

const statusEventSchema = z.object({
  type: z.literal('session.status'),
  properties: z.object({ sessionID: z.string().min(1), status: z.object({ type: z.string().min(1) }) }),
});
const recordSchema = z.object({ id: z.string().min(1), type: z.string() });
const idleTimeSchema = z.object({ id: z.string(), type: z.literal('idle'), time: z.object({ created: z.number() }) });

function lastWords(records: unknown[], idleId: string) {
  const index = records.findIndex(record => isRecord(record) && record.id === idleId);
  if (index < 0) return '';
  if (records.slice(0, index).some(record => isRecord(record) && (record.type === 'synthetic' || record.type === 'user'))) return '';
  for (const record of records.slice(index + 1)) {
    if (!isRecord(record)) continue;
    if (record.type === 'idle' || record.type === 'user' || record.type === 'synthetic') break;
    if (record.type !== 'assistant' || !Array.isArray(record.content)) continue;
    if (record.error || record.finish === 'error') return '';
    for (const part of record.content.toReversed()) {
      if (isRecord(part) && part.type === 'text' && isString(part.text)) return part.text.trim();
    }
  }
  return '';
}
const permissionRuleSchema = z.object({ action: z.string(), resource: z.string(), effect: z.enum(['allow', 'deny', 'ask']) });
const sessionSchema = z.object({
  id: z.string().min(1),
  agent: z.string().nullish(),
  model: z.object({ id: z.string().min(1), providerID: z.string().min(1), variant: z.string().optional() }).nullish(),
  location: z.object({ directory: z.string().min(1) }).nullish(),
  permissions: z.array(permissionRuleSchema).optional(),
});
const poolSessionSchema = z.object({ metadata: z.object({ openchamber: z.object({ poolId: z.string() }) }) });
const usageSessionSchema = z.object({
  model: z.object({ id: z.string().min(1), providerID: z.string().min(1) }).nullish(),
  cost: z.number(),
  tokens: z.object({
    input: z.number(),
    output: z.number(),
    reasoning: z.number(),
    cache: z.object({ read: z.number(), write: z.number() }),
  }),
});

export interface WorkflowAgentSessionOptions {
  sharesFilesystem?: () => boolean;
  recordOutput?: (runId: string, sessionId: string, jobId: string, at: number) => Promise<void>;
  buildOpenCodeUrl: SessionActivityOptions['buildOpenCodeUrl'];
  getOpenCodeAuthHeaders: SessionActivityOptions['getOpenCodeAuthHeaders'];
  knownWalkLink?: SessionActivityOptions['knownWalkLink'];
  waitForOpenCodeReady?: (timeoutMs: number, pollMs: number) => Promise<void>;
  globalEventHub: Pick<DispatchResultsOptions['globalEventHub'], 'subscribeEvent'>;
  createClient?: WorkflowClientFactory;
  fetchImpl?: typeof fetch;
  pollMs?: number;
  getSessionDirectoryCanonicalizer?: SessionDirectoryCanonicalizer | null;
  updateSessionMetadata?: ReturnType<typeof createSessionMetadataStore>['updateSessionMetadata'];
}

type AgentSessions = WorkflowRuntimeOptions['agentSessions'];
type ModelRef = NonNullable<z.infer<typeof sessionSchema>['model']>;

export const WORKFLOW_PARKED = 'workflow-parked';

export class WorkflowAgentStopped extends Error {
  constructor() {
    super('The agent was stopped');
    this.name = 'WorkflowAgentStopped';
  }
}

const parseModelRef = (value: string) => {
  const [model = '', variant] = value.split('#');
  const slash = model.indexOf('/');
  if (slash <= 0 || slash === model.length - 1) return null;
  const ref: ModelRef = { providerID: model.slice(0, slash), id: model.slice(slash + 1) };
  if (variant) ref.variant = variant;
  return ref;
};

const sameModel = (a: ModelRef, b: ModelRef | null | undefined) =>
  Boolean(b) && a.providerID === b?.providerID && a.id === b.id && (a.variant ?? null) === (b.variant ?? null);

const workflowAgentMetadata = (parentSessionId: string) => ({ openchamber: { kind: 'workflow-agent', parentID: parentSessionId } });
type RemoteOwner = { hub: string; hubLabel: string } | undefined;

type RunAgentLink = {
  kind: 'workflow-agent';
  parentID: string;
  parentKind: 'run';
  remoteOwner?: { hub: string; hubLabel: string; sessionId: string };
};

const runAgentMetadata = (runId: string, remoteOwner: RemoteOwner) => {
  const link: RunAgentLink = { kind: 'workflow-agent', parentID: runId, parentKind: 'run' };
  if (remoteOwner) link.remoteOwner = { ...remoteOwner, sessionId: runId };
  return { openchamber: runId.startsWith('pool_') ? { ...link, poolId: runId } : link };
};

type PermissionRule = z.infer<typeof permissionRuleSchema>;

const READ_ONLY_TOOLS = ['read', 'grep', 'glob'];
const readOnlyRules = (allowTools: string[]): PermissionRule[] => [
  { action: '*', resource: '*', effect: 'deny' },
  ...[...READ_ONLY_TOOLS, ...allowTools].map((tool): PermissionRule => ({ action: tool, resource: '*', effect: 'allow' })),
];

const agentPermissionsSchema = z.object({ permissions: z.array(permissionRuleSchema) });
const agentListSchema = z.array(agentPermissionsSchema);

export const readOnlyAgentRules = (agentRules: PermissionRule[], allowTools: string[]): PermissionRule[] => [
  { action: '*', resource: '*', effect: 'deny' },
  ...READ_ONLY_TOOLS.map((tool): PermissionRule => ({ action: tool, resource: '*', effect: 'allow' })),
  ...agentRules.flatMap((rule) => READ_ONLY_TOOLS
    .filter((tool) => actionMatches(tool, rule.action))
    .map((tool): PermissionRule => ({ action: tool, resource: rule.resource, effect: rule.effect === 'ask' ? 'deny' : rule.effect }))),
  ...allowTools.map((tool): PermissionRule => ({ action: tool, resource: '*', effect: 'allow' })),
];

const plainSessionRequest = async ({ createId, title, runId, remoteOwner, directory, agent, modelRef, defaults, allowTools, readOnly, canonical }: {
  createId?: string | undefined;
  title: string;
  runId: string;
  remoteOwner: RemoteOwner;
  directory: string;
  agent: string | undefined;
  modelRef: ModelRef | null;
  defaults: { model: ModelRef | null; agent: string | null } | undefined;
  allowTools: string[];
  readOnly: boolean;
  canonical: (directory: string) => Promise<string>;
}) => {
  const request: WorkflowSessionRequest = { title, metadata: runAgentMetadata(runId, remoteOwner), location: { directory: await canonical(directory) } };
  if (createId) request.id = createId;
  const useAgent = agent ?? defaults?.agent;
  const useModel = modelRef ?? defaults?.model;
  if (useAgent) request.agent = useAgent;
  if (useModel) request.model = useModel;
  if (readOnly) request.permissions = readOnlyRules(allowTools);
  else if (allowTools.length > 0) request.permissions = allowTools.map((tool) => ({ action: tool, resource: '*', effect: 'allow' as const }));
  return request;
};

export const createWorkflowAgentSessions = ({
  recordOutput,
  sharesFilesystem = () => false,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  knownWalkLink,
  waitForOpenCodeReady = async () => {},
  globalEventHub,
  createClient = OpenCode.make,
  fetchImpl = fetch,
  pollMs = POLL_MS,
  getSessionDirectoryCanonicalizer = null,
  updateSessionMetadata,
}: WorkflowAgentSessionOptions) => {
  const waiters = new Map<string, Set<() => void>>();
  const released = new Set<string>();
  const activityProbe = createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, knownWalkLink });
  const readShell = createShellReader({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs: 10_000 });

  const fetchCurrentOpenCode = async (...[input, init]: Parameters<typeof fetch>) => {
    const { origin } = new URL(buildOpenCodeUrl('/api/info', ''));
    const target = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    for (const [name, value] of Object.entries(getOpenCodeAuthHeaders())) headers.set(name, value);
    const url = `${origin}${target.pathname}${target.search}`;
    return fetchImpl(input instanceof Request ? new Request(url, input) : url, { ...init, headers });
  };

  const getClient = async (directory: string) => {
    await waitForOpenCodeReady(10_000, 250);
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    return createClient({ baseUrl: new URL(buildOpenCodeUrl('/api/info', '')).origin, headers, fetch: fetchCurrentOpenCode });
  };

  const postSynthetic = async (sessionId: string, body: SyntheticMessage) => {
    const response = await fetchImpl(buildOpenCodeUrl(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, ''), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw Object.assign(new Error(`OpenCode refused the synthetic message with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`), { status: response.status });
    }
  };

  const tellRemotePlace = (sessionId: string, directory: string, hubLabel: string) => postSynthetic(sessionId, {
    id: createMessageId(Date.now()),
    text: remoteChildPlaceNote({ directory, hubLabel }),
    description: "Part of another session's work",
    metadata: { source: OPERATOR_CHILD_NOTE_SOURCE },
    delivery: 'steer',
    resume: false,
  }).catch((error: Error) => {
    console.warn(`[workflows] could not tell ${sessionId} where it works:`, error.message);
  });

  const unsubscribe = globalEventHub.subscribeEvent((event) => {
    for (const payload of event?.translated?.() ?? []) {
      const status = statusEventSchema.safeParse(payload);
      if (!status.success || status.data.properties.status.type !== 'idle') continue;
      for (const wake of waiters.get(status.data.properties.sessionID) ?? []) wake();
    }
  });

  const pause = (sessionId: string, signal: AbortSignal) => new Promise<void>((resolve) => {
    const set = waiters.get(sessionId) ?? new Set<() => void>();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      set.delete(done);
      if (set.size === 0) waiters.delete(sessionId);
      resolve();
    };
    const timer = setTimeout(done, pollMs);
    timer.unref?.();
    set.add(done);
    waiters.set(sessionId, set);
    signal.addEventListener('abort', done, { once: true });
  });

  const readRecords = async (client: WorkflowSessionClient, sessionId: string, baselines: (string | null)[] = []) => {
    const page = await client.message.list({ sessionID: sessionId, limit: RECORD_PAGE_LIMIT, order: 'desc' });
    if (!Array.isArray(page?.data)) return null;
    return withOlderRecords(page, RECORD_PAGE_LIMIT, baselines, async (cursor) => {
      const older = await client.message.list({ sessionID: sessionId, limit: RECORD_PAGE_LIMIT, cursor });
      return Array.isArray(older?.data) ? older : null;
    });
  };

  const newestIdleId = (records: NonNullable<Awaited<ReturnType<typeof readRecords>>>) => {
    const idle = records.map((record) => recordSchema.safeParse(record)).find(
      (parsed): parsed is z.ZodSafeParseSuccess<z.infer<typeof recordSchema>> => parsed.success && parsed.data.type === 'idle',
    );
    return idle?.data.id ?? null;
  };

  const latestIdleId = async (client: WorkflowSessionClient, sessionId: string) => {
    const records = await readRecords(client, sessionId);
    if (!records) throw new Error(`Could not read the records of session ${sessionId}`);
    return newestIdleId(records);
  };

  const hasPrompt = async (directory: string, sessionID: string, messageId: string, afterIdleId: string | null, signal: AbortSignal) => {
    const client = await getClient(directory);
    let cursor: string | undefined;
    do {
      const page = await client.message.list({ sessionID, limit: RECORD_PAGE_LIMIT, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal });
      for (const record of page.data) {
        if (record.id === messageId && record.type === 'user') return true;
        if (record.id === afterIdleId) return false;
      }
      cursor = page.cursor?.next ?? undefined;
    } while (cursor);
    return false;
  };

  const isPoolRun = async (client: WorkflowSessionClient, sessionId: string, runId: string | undefined) => {
    if (runId) return runId.startsWith('pool_');
    try {
      return poolSessionSchema.safeParse(await client.session.get({ sessionID: sessionId })).success;
    } catch (error) {
      return isSessionNotFound(error) ? false : null;
    }
  };

  const cancelJob = async (client: WorkflowSessionClient, job: RunningSessionJob, noted: Set<string>, directory?: string) => {
    const again = noted.has(job.id);
    const shell = directory ? { id: job.id, location: { directory } } : { id: job.id };
    if (!again) {
      noted.add(job.id);
      await postSynthetic(job.sessionID, {
        id: createMessageId(Date.now()),
        text: `This squad task ended, and that stopped your background work ${job.command ? `\`${job.command}\` ` : ''}(ID: ${job.id}). Do not start it again.`,
        description: 'Background work stopped with the squad task',
        metadata: { source: 'openchamber-pool' },
        delivery: 'steer',
        resume: false,
      }).catch(() => undefined);
    }
    try {
      await client.experimental.job.cancel({ id: job.id, quiet: true }).catch((error) => {
        if (job.kind !== 'shell') throw error;
        return client.shell.remove(shell);
      });
      if (again && job.kind === 'shell') await client.shell.remove(shell);
      return true;
    } catch (error) {
      console.warn(`[workflows] could not stop background job ${job.id} of ${job.sessionID}, so its squad claim stays held:`, hasErrorMessage(error) ? error.message ?? error : error);
      return false;
    }
  };

  const descendsFrom = async (client: WorkflowSessionClient, id: string, ancestor: string) => {
    let current: string | null = id;
    for (let depth = 0; current && depth < MAX_LINEAGE_DEPTH; depth += 1) {
      const known: SessionWalkLink | undefined = knownWalkLink?.(current);
      current = known ? known.id : await client.session.get({ sessionID: current }).then(sessionWalkParentId, () => null);
      if (current === ancestor) return true;
    }
    return false;
  };

  const interruptDescendants = (client: WorkflowSessionClient, sessionId: string, statuses: ActiveSessionStatuses) =>
    Promise.all(Object.keys(statuses).map(async (id) => {
      if (id === sessionId || !await descendsFrom(client, id, sessionId)) return;
      await client.session.interrupt({ sessionID: id }).catch((error) => {
        console.warn(`[workflows] could not interrupt ${id}, so the squad claim of ${sessionId} stays held:`, hasErrorMessage(error) ? error.message ?? error : error);
      });
    }));

  const createReportHold = (client: WorkflowSessionClient, sessionId: string, runId: string | undefined, directory: string, afterIdleId: string | null, coordinator: boolean) => {
    let pool: boolean | null = null;
    let quiet: { key: string | null; since: number } | null = null;
    const noted = new Set<string>();
    const told = new Set<string>();
    const lost = new Map<string, RunningSessionJob>();
    const cancelled = new Set<string>();
    const checked = new Map<string, number>();
    const ended = new Set<string>();
    const homes = new Map<string, string>();
    const outputs = new Map<string, number>();
    let leftRunning: string[] | undefined;
    let implicitWait: { idleId: string | null; ids: string[] } | undefined;
    let jobRunning = false;
    let jobIdle: string | null = null;

    const isLost = async (job: RunningSessionJob) => {
      if (lost.has(job.id) || cancelled.has(job.id)) return true;
      if (job.kind !== 'shell' || Date.now() - (checked.get(job.id) ?? -Infinity) < SHELL_CHECK_MS) return false;
      const owner = await activityProbe.fetchSubagentLink(job.sessionID);
      if (owner === null) return false;
      const home = await canonicalizeWith(getSessionDirectoryCanonicalizer?.(), directory);
      let shell: Awaited<ReturnType<typeof readShell>> = 'gone';
      for (const place of new Set([owner?.directory ?? home, home])) {
        shell = await readShell(job.id, place);
        if (shell === 'gone') continue;
        if (shell) homes.set(job.id, place);
        break;
      }
      if (!shell) return false;
      if (shell !== 'gone' && runId?.startsWith('pool_') && sessionId === job.sessionID && recordOutput && sharesFilesystem()) {
        const at = await shellOutputTime(shell.file);
        if (at !== undefined && outputs.get(job.id) !== at) {
          await recordOutput(runId, sessionId, job.id, at).then(() => outputs.set(job.id, at), () => undefined);
        }
      }
      checked.set(job.id, Date.now());
      const over = shell === 'gone' || (shell.status !== 'running' && ended.has(job.id));
      if (shell !== 'gone' && shell.status !== 'running') ended.add(job.id);
      if (over) lost.set(job.id, job);
      return over;
    };

    const runningJobs = async () => {
      const jobs = await activityProbe.fetchRunningBackgroundJobs(sessionId);
      if (!jobs?.length) return jobs;
      const over = await Promise.all(jobs.map(isLost));
      return jobs.filter((_job, index) => !over[index]);
    };

    const stopJobs = (jobs: RunningSessionJob[]) => Promise.all(jobs.map(async (job) => {
      const stopped = await cancelJob(client, job, noted, homes.get(job.id));
      if (!stopped) return;
      if (job.kind === 'shell') checked.delete(job.id);
      else cancelled.add(job.id);
    }));

    const inGrace = (key: string | null, grace = REPORT_GRACE_MS) => {
      if (quiet?.key !== key) quiet = { key, since: Date.now() };
      return Date.now() - quiet.since < grace;
    };

    const tellOnce = async (cause: string, text: string, records: unknown[], description = 'OpenCode restarted') => {
      const id = `msg_${createHash('sha256').update(JSON.stringify([sessionId, afterIdleId, cause])).digest('hex').slice(0, 40)}`;
      if (told.has(id) || records.some((record) => isRecord(record) && record.id === id)) return false;
      try {
        await postSynthetic(sessionId, {
          id, text, description, metadata: { source: 'openchamber-pool' }, delivery: 'steer', resume: true,
        });
      } catch (error) {
        if (!isRecord(error) || error.status !== 409) return true;
      }
      told.add(id);
      quiet = null;
      return true;
    };

    return {
      reset: () => { quiet = null; },
      activity: () => jobRunning ? 'job' as const : 'idle' as const,
      commands: () => leftRunning,
      stopDescendants: async (statuses: ActiveSessionStatuses) => {
        if (!released.has(sessionId)) return;
        pool ??= await isPoolRun(client, sessionId, runId);
        if (!pool) return;
        await stopJobs(await runningJobs() ?? []);
        await interruptDescendants(client, sessionId, statuses);
      },
      holds: async ({ state, text }: DispatchOutcome, idleId: string | null, records: unknown[], { reported, parked, handoff, peerRequests }: TurnAddress) => {
        jobRunning = false;
        const stopping = released.has(sessionId) || state !== 'completed';
        pool ??= await isPoolRun(client, sessionId, runId);
        if (pool === false) return false;
        const jobs = pool ? await runningJobs() : null;
        if (jobs === undefined) return false;
        const report = latestReport(records, afterIdleId);
        const answer = readReport(text);
        const accepted = reported ? reported() : report?.state === 'final';
        const peer = coordinator && handoff && !stopping && peerRequests?.().length;
        if (peer && (!jobs || jobs.length || (jobIdle === idleId && inGrace(idleId)))) {
          jobRunning = Boolean(jobs?.length);
          jobIdle = idleId;
          if (!jobs || jobs.length) quiet = null;
          return true;
        }
        const finished = stopping || accepted || (coordinator && report?.state === 'waiting') ||
          (!handoff && answer.success && answer.data.state !== 'waiting' && answer.data.state !== 'progress');
        if (!released.has(sessionId) && (accepted || (finished && !stopping))) {
          leftRunning = jobs?.map(job => `Left running: ${job.command ?? job.kind} (${job.id})`);
          return false;
        }
        if (jobs && !finished && report?.state === 'waiting' && (report.ids.length || report.idleId === idleId)) {
          if (!report.ids.length && implicitWait?.idleId !== report.idleId) {
            if (!parked || await parked([])) return true;
            implicitWait = { idleId: report.idleId, ids: jobs.map(job => job.id) };
          }
          const ids = report.ids.length ? report.ids : implicitWait?.ids ?? [];
          const ended = ids.filter(id => !jobs.some(job => job.id === id || job.childSessionID === id || job.sessionID === id));
          if (report.ids.length && ended.length === ids.length && await parked?.(ids)) return true;
          jobRunning = ended.length < ids.length;
          if (ended.length || !ids.length) {
            const cause = `wait:${report.idleId}`;
            if (report.ids.length && inGrace(`${cause}:${jobs.length === 0 ? 'idle' : 'busy'}`)) return true;
            const what = ended.length ? `The work you waited for ended or disappeared: ${ended.join(', ')}.` : 'Nothing you started is left to wake you.';
            if (await tellOnce(cause, `${what} Check the result and report where things stand with ${REPORT_TOOL}.`, records, 'Status check')) return true;
            if (!report.ids.length && inGrace(cause)) return true;
            return jobs.length > 0;
          }
        }
        if (!jobs || jobs.length > 0) {
          if (jobs?.length) jobIdle = idleId;
          quiet = null;
          if (stopping) await stopJobs(jobs ?? []);
          return true;
        }
        if (finished) return false;
        const waiting = report?.state === 'waiting' && report.idleId === idleId;
        const passText = handoff && text && !waiting && !lost.size && jobIdle !== idleId && (!coordinator || peer);
        if (!passText && inGrace(idleId)) return true;
        const baseline = records.map((record) => idleTimeSchema.safeParse(record).data).find((record) => record?.id === afterIdleId);
        const mine = [...lost.values()].filter(({ startedAt }) => startedAt >= (baseline?.time.created ?? 0));
        if (!mine.length) return false;
        const commands = mine.map(({ id, command }) => `- ${command?.slice(0, 300) ?? 'command'} (ID: ${id})`).join('\n');
        return tellOnce(JSON.stringify(mine.map(({ id }) => id).sort()),
          `OpenCode restarted, and that ended your background work. Its result will not arrive:\n${commands}\nCheck what it finished and start it again if you still need it. Then send your final report with ${REPORT_TOOL}.`, records);
      },
      cutShort: async (records: unknown[], reported?: () => boolean): Promise<WorkflowTurnOutcome | null> => {
        const jobs = await runningJobs();
        const stopping = released.has(sessionId);
        const accepted = !stopping && (reported ? reported() : latestReport(records, afterIdleId)?.state === 'final');
        if (!accepted && (jobs === null || jobs?.length)) {
          quiet = null;
          if (stopping) await stopJobs(jobs ?? []);
          return null;
        }
        const newest = records.map((record) => recordSchema.safeParse(record).data).find((record) => record?.type === 'assistant' || record?.type === 'idle');
        const key = `cut:${newest?.id ?? ''}`;
        if (inGrace(key, stopping ? REPORT_GRACE_MS : CUT_TURN_GRACE_MS)) return null;
        const idleId = records.map((record) => recordSchema.safeParse(record).data).find((record) => record?.type === 'idle')?.id;
        const seen = idleId ? { idleId } : {};
        if (accepted) return { state: 'completed', text: '', errorMessage: '', ...seen, leftRunning: jobs?.map(job => `Left running: ${job.command ?? job.kind} (${job.id})`) };
        if (stopping) return { state: 'cancelled', text: '', errorMessage: 'The worker was stopped', ...seen };
        if (await tellOnce(key,
          `OpenCode restarted in the middle of your turn. Continue from where you left off without repeating finished work. Background commands you started before the restart may have ended with it. Then send your final report with ${REPORT_TOOL}.`, records)) return null;
        return { state: 'error', text: '', errorMessage: 'OpenCode restarted in the middle of the worker\'s turn, and the worker did not continue. What should it do next?', ...seen };
      },
    };
  };

  const waitForTurn = async (client: WorkflowSessionClient, sessionId: string, directory: string, afterIdleId: string | null, signal: AbortSignal, turn: TurnAddress) => {
    const { runId, reported, coordinator = false, observe } = turn;
    const hold = createReportHold(client, sessionId, runId, directory, afterIdleId, coordinator);
    let held = false;
    try {
      for (;;) {
        if (signal.aborted) throw new WorkflowAgentStopped();
        const statuses = await activityProbe.fetchActiveSessionStatuses();
        const poolClaim = runId?.startsWith('pool_') && !released.has(sessionId);
        const working = statuses && !statuses[sessionId]
          ? poolClaim && !(coordinator && turn.peerRequests?.().length) ? false : await activityProbe.hasWorkingChildren(sessionId, statuses)
          : null;
        if (statuses?.[sessionId]) observe?.('active');
        if (working === false) {
          const records = await readRecords(client, sessionId, [afterIdleId]).catch((error) => {
            if ((held || released.has(sessionId)) && isSessionNotFound(error)) throw error;
            return null;
          });
          const outcome = records ? readDispatchOutcome(records, 0, afterIdleId) : null;
          if (records && runId?.startsWith('pool_') && (!outcome || (isUnfinishedTurn(records) && !released.has(sessionId)))) {
            const cut = await hold.cutShort(records, reported);
            if (cut) return cut;
          } else if (records && outcome) {
            const newest = newestIdleId(records);
            const idleId = newest && realIdleId(records, newest);
            if (turn.handoff && idleId && outcome.state === 'completed') {
              const report = latestReport(records, afterIdleId);
              outcome.text = !coordinator && report?.state === 'waiting' && report.idleId === idleId ? '' : lastWords(records, idleId);
            }
            held = await hold.holds(outcome, idleId, records, turn);
            if (held) observe?.(hold.activity());
            if (!held) {
              if (!idleId || !runId?.startsWith('pool_')) return outcome;
              const context = await reportContext(client, sessionId, records, newest ?? idleId, RECORD_PAGE_LIMIT).catch(() => undefined);
              return { ...outcome, idleId, context, leftRunning: hold.commands() };
            }
          }
        } else {
          hold.reset();
          if (statuses && !statuses[sessionId]) await hold.stopDescendants(statuses);
        }
        await pause(sessionId, signal);
      }
    } finally {
      released.delete(sessionId);
    }
  };

  type OnPrompt = ((afterIdleId: string | null) => void | Promise<void>) | undefined;

  const prompt = async (client: WorkflowSessionClient, sessionId: string, directory: string, text: string, signal: AbortSignal, onPrompt: OnPrompt, admission: PromptAdmission | undefined, turn: TurnAddress) => {
    const afterIdleId = admission?.afterIdleId === undefined ? await latestIdleId(client, sessionId) : admission.afterIdleId;
    if (signal.aborted) throw new WorkflowAgentStopped();
    if (admission) {
      await admission.beforePrompt(afterIdleId);
      if (signal.aborted) throw new WorkflowAgentStopped();
      await client.session.prompt({ sessionID: sessionId, id: admission.id, text });
      await onPrompt?.(afterIdleId);
    } else {
      await onPrompt?.(afterIdleId);
      await client.session.prompt({ sessionID: sessionId, text });
    }
    if (signal.aborted && signal.reason !== WORKFLOW_PARKED) {
      await client.session.interrupt({ sessionID: sessionId }).catch(() => undefined);
      throw new WorkflowAgentStopped();
    }
    return waitForTurn(client, sessionId, directory, afterIdleId, signal, turn);
  };

  const interrupt: AgentSessions['interrupt'] = async (directory, sessionId) => {
    released.add(sessionId);
    for (const wake of waiters.get(sessionId) ?? []) wake();
    try {
      const client = await getClient(directory);
      await client.session.interrupt({ sessionID: sessionId });
    } catch (error) {
      console.warn(`[workflows] could not interrupt agent session ${sessionId}:`, hasErrorMessage(error) ? error.message ?? error : error);
    }
  };

  const keepAgentReadLimits = async (client: Awaited<ReturnType<typeof getClient>>, sessionId: string, agentId: string | null | undefined, allowTools: string[]) => {
    if (!await waitForLocationPlugins(client)) throw new Error(LOCATION_PLUGINS_NOT_READY);
    const [selected] = agentId
      ? [agentPermissionsSchema.parse((await client.agent.get({ agentID: agentId })).data)]
      : agentListSchema.parse((await client.agent.list()).data);
    if (!selected) throw new Error('OpenCode lists no agent for the read-only session');
    const { permissions } = selected;
    await client.session.update({ sessionID: sessionId, permissions: readOnlyAgentRules(permissions, allowTools) });
  };

  const start: AgentSessions['start'] = async (turn) => {
    const { directory, parentSessionId, runId = '', requestId, approvedRound, remoteOwner, defaults, forkFromSessionId, createId, existingForkId, title, agent, model, readOnly = false, text, signal, onSession, onPrompt, admission } = turn;
    let allowTools = turn.allowTools ?? [];
    const client = await getClient(directory);
    const poolFence = runId.startsWith('pool_') ? requestId : undefined;
    if (runId.startsWith('pool_')) {
      if (forkFromSessionId) throw new OpenChamberControlError('Squad workers need a dedicated session', 400);
      allowTools = readOnly ? workerTools : [];
    }
    let modelRef = model ? parseModelRef(model) : null;
    if (model && !modelRef) throw new OpenChamberControlError(`model must be provider/model or provider/model#variant, got ${model}`, 400, { code: 'invalid_workflow_model' });
    if (forkFromSessionId) {
      const source = sessionSchema.parse(await client.session.get({ sessionID: forkFromSessionId }));
      if (signal.aborted) throw new WorkflowAgentStopped();
      const created = sessionSchema.parse(existingForkId
        ? await client.session.get({ sessionID: existingForkId })
        : await client.session.fork({ sessionID: forkFromSessionId }));
      await onSession(created.id);
      if (signal.aborted) throw new WorkflowAgentStopped();
      const permissions: PermissionRule[] = readOnly ? readOnlyRules(allowTools) : [
        ...(source.permissions ?? []).filter((rule) => rule.action !== WORKFLOW_ANSWER_TOOL),
        { action: WORKFLOW_ANSWER_TOOL, resource: '*', effect: allowTools.includes(WORKFLOW_ANSWER_TOOL) ? 'allow' : 'deny' },
      ];
      await client.session.update(parentSessionId
        ? { sessionID: created.id, title, metadata: workflowAgentMetadata(parentSessionId), permissions }
        : { sessionID: created.id, title, metadata: runAgentMetadata(runId, remoteOwner), permissions });
      const useAgent = agent ?? source.agent;
      if (useAgent && useAgent !== created.agent) await client.session.switchAgent({ sessionID: created.id, agent: useAgent });
      const useModel = modelRef ?? source.model;
      if (useModel && !sameModel(useModel, created.model)) {
        const { variant, ...ref } = useModel;
        await client.session.switchModel({ sessionID: created.id, model: variant === undefined ? ref : { ...ref, variant } });
      }
      if (readOnly) await keepAgentReadLimits(client, created.id, useAgent ?? created.agent, allowTools);
      if (remoteOwner) await tellRemotePlace(created.id, created.location?.directory || directory, remoteOwner.hubLabel);
      const outcome = await prompt(client, created.id, directory, text, signal, onPrompt, admission, turn);
      return { sessionId: created.id, outcome };
    }
    if (!parentSessionId) {
      const request = await plainSessionRequest({ createId, title, runId, remoteOwner, directory, agent, modelRef, defaults, allowTools, readOnly, canonical: (path) => canonicalizeWith(getSessionDirectoryCanonicalizer?.(), path) });
      if (poolFence) request.metadata = { openchamber: { ...runAgentMetadata(runId, remoteOwner).openchamber, poolFence } };
      if (!readOnly && runId.startsWith('pool_')) request.permissions = workerPermissions([]);
      const created = sessionSchema.parse(await client.session.create(request));
      await onSession(created.id);
      if (remoteOwner) await tellRemotePlace(created.id, created.location?.directory || request.location?.directory || directory, remoteOwner.hubLabel);
      if (readOnly) await keepAgentReadLimits(client, created.id, created.agent, allowTools);
      if (signal.aborted) throw new WorkflowAgentStopped();
      return { sessionId: created.id, outcome: await prompt(client, created.id, directory, text, signal, onPrompt, admission, turn) };
    }
    const parent = sessionSchema.parse(await client.session.get({ sessionID: parentSessionId }));
    if (!modelRef && parent.model) modelRef = parent.model;
    const request: WorkflowSessionRequest = {
      title,
      metadata: approvedRound
        ? { openchamber: { ...workflowAgentMetadata(parentSessionId).openchamber, roundId: runId } }
        : runId.startsWith('pool_')
        ? { openchamber: { ...workflowAgentMetadata(parentSessionId).openchamber, poolId: runId, ...(poolFence && { poolFence }) } }
        : workflowAgentMetadata(parentSessionId),
      location: {
        directory: await canonicalizeWith(getSessionDirectoryCanonicalizer?.(), approvedRound || runId.startsWith('pool_') ? directory : parent.location?.directory || directory),
      },
    };
    if (agent) request.agent = agent;
    if (modelRef) request.model = modelRef;
    const permissions: PermissionRule[] = readOnly ? readOnlyRules(allowTools) : [
      ...(parent.permissions ?? []),
      ...allowTools.map((tool): PermissionRule => ({ action: tool, resource: '*', effect: 'allow' })),
    ];
    if (!readOnly && runId.startsWith('pool_')) request.permissions = workerPermissions(permissions);
    else if (permissions.length > 0) request.permissions = permissions;
    const created = sessionSchema.parse(await client.session.create(request));
    await onSession(created.id);
    if (readOnly) await keepAgentReadLimits(client, created.id, created.agent, allowTools);
    if (signal.aborted) throw new WorkflowAgentStopped();
    const outcome = await prompt(client, created.id, directory, text, signal, onPrompt, admission, turn);
    return { sessionId: created.id, outcome };
  };

  const createSession: AgentSessions['createSession'] = async ({ directory, title }) => {
    const client = await getClient(directory);
    const location = { directory: await canonicalizeWith(getSessionDirectoryCanonicalizer?.(), directory) };
    return sessionSchema.parse(await client.session.create({ title, location })).id;
  };

  const followUp: AgentSessions['followUp'] = async (turn) => {
    const { runId, requestId, directory, sessionId, text, signal, onPrompt, admission } = turn;
    released.delete(sessionId);
    const client = await getClient(directory);
    if (runId?.startsWith('pool_') && requestId) {
      const claim: MetadataDecider = (metadata) => {
        const link = metadata?.openchamber;
        if (!isRecord(link) || link.kind !== 'workflow-agent' || link.poolId !== runId) {
          throw new OpenChamberControlError('The worker no longer belongs to this squad', 409, { code: 'workflow_session_gone' });
        }
        return link.poolFence === requestId ? null : { openchamber: { poolFence: requestId } };
      };
      const { metadata, parentID, permissions = [] } = await client.session.get({ sessionID: sessionId });
      const link = metadata?.openchamber;
      const changed = claim(parentID ? undefined : metadata);
      const rules = workerPermissions(permissions);
      if (rules !== permissions) await client.session.update({ sessionID: sessionId, permissions: rules });
      if (changed && isRecord(link)) {
        if (updateSessionMetadata) await updateSessionMetadata(sessionId, claim, { directory });
        else await client.session.update({ sessionID: sessionId, metadata: { ...metadata, openchamber: { ...link, poolFence: requestId } } });
      }
    }
    return prompt(client, sessionId, directory, text, signal, onPrompt, admission, turn);
  };

  const attach: AgentSessions['attach'] = async (turn) => {
    const { directory, sessionId, afterIdleId, signal } = turn;
    const client = await getClient(directory);
    return waitForTurn(client, sessionId, directory, afterIdleId, signal, turn);
  };

  const readUsage: AgentSessions['readUsage'] = async ({ directory, sessionId }) => {
    const client = await getClient(directory);
    const session = usageSessionSchema.safeParse(await client.session.get({ sessionID: sessionId }).catch(() => null));
    if (!session.success) return null;
    const { model, cost, tokens } = session.data;
    return {
      model: model ? `${model.providerID}/${model.id}` : null,
      usage: { cost, input: tokens.input, output: tokens.output, reasoning: tokens.reasoning, cacheRead: tokens.cache.read, cacheWrite: tokens.cache.write },
    };
  };

  const sessionGone: AgentSessions['sessionGone'] = async ({ directory, sessionId, signal }) => {
    const bounded = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    let onAbort = () => {};
    const abandoned = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(bounded.reason);
      if (bounded.aborted) onAbort();
      else bounded.addEventListener('abort', onAbort, { once: true });
    });
    try {
      await Promise.race([abandoned, (async () => {
        const client = await getClient(directory);
        await client.session.get({ sessionID: sessionId });
      })()]);
      return false;
    } catch (error) {
      return !bounded.aborted && isSessionNotFound(error);
    } finally {
      bounded.removeEventListener('abort', onAbort);
    }
  };

  const runsCommand = async (sessionId: string) => ((await activityProbe.fetchRunningBackgroundJobs(sessionId))?.length ?? 0) > 0;

  return { start, createSession, followUp, attach, interrupt, readUsage, sessionGone, hasPrompt, postSynthetic, runsCommand, runningJobs: activityProbe.fetchRunningBackgroundJobs, stop: unsubscribe };
};
