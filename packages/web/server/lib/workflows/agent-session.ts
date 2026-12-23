import { OpenCode } from '@opencode/client';
import { z } from 'zod';

import { readDispatchOutcome, realIdleId, withOlderRecords } from '../dispatch-results/turns.js';
import { reportContext } from '../dispatch-results/context.js';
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
import type { ActiveSessionStatuses, RunningSessionJob, SessionActivityOptions } from '../opencode/session-activity.js';
import { isRecord } from '../shared/guards.js';
import { sessionWalkParentId } from '../session-lineage.js';
import { hasErrorMessage } from './contracts.js';
import type { PromptAdmission, SyntheticMessage, WorkflowRuntimeOptions } from './contracts.js';
import type { WorkflowClientFactory, WorkflowSessionClient, WorkflowSessionRequest } from './opencode-client.js';

const POLL_MS = 5_000;
const RECORD_PAGE_LIMIT = 50;
const REPORT_GRACE_MS = 30_000;
const MAX_LINEAGE_DEPTH = 8;

function reportedThisTurn(records: unknown[]) {
  let inTurn = false;
  for (const record of records) {
    if (!isRecord(record)) continue;
    if (record.type === 'idle') {
      if (inTurn) break;
      inTurn = true;
    }
    if (!inTurn || record.type !== 'assistant' || !Array.isArray(record.content)) continue;
    for (const part of record.content) {
      if (!isRecord(part) || part.type !== 'tool' || part.name !== REPORT_TOOL || !isRecord(part.state)) continue;
      const { status, metadata, input } = part.state;
      if (status !== 'completed' || !isRecord(metadata) || !isRecord(metadata.openchamber) || metadata.openchamber.ok !== true || !isRecord(input)) continue;
      const state = isRecord(input.parameters) ? input.parameters.state : input.state;
      if (state !== 'progress' && state !== 'waiting') return true;
    }
  }
  return false;
}

const statusEventSchema = z.object({
  type: z.literal('session.status'),
  properties: z.object({ sessionID: z.string().min(1), status: z.object({ type: z.string().min(1) }) }),
});
const recordSchema = z.object({ id: z.string().min(1), type: z.string() });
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
  buildOpenCodeUrl: SessionActivityOptions['buildOpenCodeUrl'];
  getOpenCodeAuthHeaders: SessionActivityOptions['getOpenCodeAuthHeaders'];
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
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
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
  const activityProbe = createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl });

  const getClient = async (directory: string) => {
    await waitForOpenCodeReady(10_000, 250);
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    return createClient({ baseUrl: new URL(buildOpenCodeUrl('/api/info', '')).origin, headers, fetch: fetchImpl });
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

  const cancelJob = async (client: WorkflowSessionClient, job: RunningSessionJob, noted: Set<string>) => {
    if (!noted.has(job.id)) {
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
        return client.shell.remove({ id: job.id });
      });
    } catch (error) {
      console.warn(`[workflows] could not stop background job ${job.id} of ${job.sessionID}, so its squad claim stays held:`, hasErrorMessage(error) ? error.message ?? error : error);
    }
  };

  const descendsFrom = async (client: WorkflowSessionClient, id: string, ancestor: string) => {
    let current: string | null = id;
    for (let depth = 0; current && depth < MAX_LINEAGE_DEPTH; depth += 1) {
      current = await client.session.get({ sessionID: current }).then(sessionWalkParentId, () => null);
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

  const createReportHold = (client: WorkflowSessionClient, sessionId: string, runId: string | undefined) => {
    let pool: boolean | null = null;
    let quiet: { idleId: string | null; since: number } | null = null;
    const noted = new Set<string>();
    return {
      reset: () => { quiet = null; },
      stopDescendants: async (statuses: ActiveSessionStatuses) => {
        if (!released.has(sessionId)) return;
        pool ??= await isPoolRun(client, sessionId, runId);
        if (!pool) return;
        const jobs = await activityProbe.fetchRunningBackgroundJobs(sessionId);
        await Promise.all((jobs ?? []).map((job) => cancelJob(client, job, noted)));
        await interruptDescendants(client, sessionId, statuses);
      },
      holds: async ({ state, text }: DispatchOutcome, idleId: string | null, records: unknown[]) => {
        const stopping = released.has(sessionId) || state !== 'completed';
        pool ??= await isPoolRun(client, sessionId, runId);
        if (pool === false) return false;
        const jobs = pool ? await activityProbe.fetchRunningBackgroundJobs(sessionId) : null;
        if (jobs === undefined) return false;
        if (!jobs || jobs.length > 0) {
          quiet = null;
          if (stopping) await Promise.all((jobs ?? []).map((job) => cancelJob(client, job, noted)));
          return true;
        }
        if (stopping || reportedThisTurn(records) || readReport(text).success) return false;
        if (quiet?.idleId !== idleId) quiet = { idleId, since: Date.now() };
        return Date.now() - quiet.since < REPORT_GRACE_MS;
      },
    };
  };

  const waitForTurn = async (client: WorkflowSessionClient, sessionId: string, afterIdleId: string | null, signal: AbortSignal, runId?: string) => {
    const hold = createReportHold(client, sessionId, runId);
    let held = false;
    try {
      for (;;) {
        if (signal.aborted) throw new WorkflowAgentStopped();
        const statuses = await activityProbe.fetchActiveSessionStatuses();
        const working = statuses && !statuses[sessionId] ? await activityProbe.hasWorkingChildren(sessionId, statuses) : null;
        if (working === false) {
          const records = await readRecords(client, sessionId, [afterIdleId]).catch((error) => {
            if (held && isSessionNotFound(error)) throw error;
            return null;
          });
          const outcome = records ? readDispatchOutcome(records, 0, afterIdleId) : null;
          if (records && outcome) {
            const newest = newestIdleId(records);
            const idleId = newest && realIdleId(records, newest);
            held = await hold.holds(outcome, idleId, records.slice(records.findIndex(({ id }) => id === idleId)));
            if (!held) {
              if (!idleId || !runId?.startsWith('pool_')) return outcome;
              const context = await reportContext(client, sessionId, records, newest ?? idleId, RECORD_PAGE_LIMIT).catch(() => undefined);
              return { ...outcome, idleId, context };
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

  const prompt = async (client: WorkflowSessionClient, sessionId: string, text: string, signal: AbortSignal, onPrompt: OnPrompt, admission?: PromptAdmission, runId?: string) => {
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
    return waitForTurn(client, sessionId, afterIdleId, signal, runId);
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

  const start: AgentSessions['start'] = async ({ directory, parentSessionId, runId = '', requestId, approvedRound, remoteOwner, defaults, forkFromSessionId, createId, existingForkId, title, agent, model, allowTools = [], readOnly = false, text, signal, onSession, onPrompt, admission }) => {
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
      const outcome = await prompt(client, created.id, text, signal, onPrompt, admission, runId);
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
      return { sessionId: created.id, outcome: await prompt(client, created.id, text, signal, onPrompt, admission, runId) };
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
    const outcome = await prompt(client, created.id, text, signal, onPrompt, admission, runId);
    return { sessionId: created.id, outcome };
  };

  const createSession: AgentSessions['createSession'] = async ({ directory, title }) => {
    const client = await getClient(directory);
    const location = { directory: await canonicalizeWith(getSessionDirectoryCanonicalizer?.(), directory) };
    return sessionSchema.parse(await client.session.create({ title, location })).id;
  };

  const followUp: AgentSessions['followUp'] = async ({ runId, requestId, directory, sessionId, text, signal, onPrompt, admission }) => {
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
    return prompt(client, sessionId, text, signal, onPrompt, admission, runId);
  };

  const attach: AgentSessions['attach'] = async ({ runId, directory, sessionId, afterIdleId, signal }) => {
    const client = await getClient(directory);
    return waitForTurn(client, sessionId, afterIdleId, signal, runId);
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

  return { start, createSession, followUp, attach, interrupt, readUsage, sessionGone, hasPrompt, postSynthetic, stop: unsubscribe };
};
