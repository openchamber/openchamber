import { OpenCode, type JsonValue } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { WorkflowAgentStopped } from '../../workflow-stopped.js';
import { createTurnHold, recordSchema } from '../../workflow-hold.js';
import { isObserved } from '../../workflow-observation.js';
import { reportContext } from '../dispatch-results/context.js';
import { createMessageId } from '../dispatch-results/message.js';
import { readDispatchOutcome, realIdleId, withOlderRecords } from '../dispatch-results/turns.js';
import { WORKFLOW_ANSWER_TOOL } from '../openchamber-control/actions.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { OPERATOR_CHILD_NOTE_SOURCE, remoteChildPlaceNote } from '../openchamber-sessions/create-session.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { MetadataDecider } from '../openchamber-sessions/session-metadata-store.js';
import { canonicalizeWith } from '../opencode/directory-canonicalization.js';
import { LOCATION_PLUGINS_NOT_READY, waitForLocationPlugins } from '../opencode/location-plugins.js';
import { actionMatches } from '../opencode/permission-rules.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { createShellReader } from '../opencode/shell-state.js';
import { workerPermissions, workerTools } from '../pools/worker-policy.js';
import { isRecord } from '../shared/guards.js';
import { hasErrorMessage } from './contracts.js';
import type * as API from '../../../contracts/lib/workflows/agent-session.js';
import type { AgentModelRef, PromptAdmission, SyntheticMessage, TurnAddress, WorkflowAgentSessions, WorkflowTurnOutcome } from '../../../contracts/lib/workflows/contracts.js';
import type { WorkflowSessionClient, WorkflowSessionRequest } from './opencode-client.js';

export type { WorkflowAgentSessionOptions } from '../../../contracts/lib/workflows/agent-session.js';
export { WorkflowAgentStopped };
export const WORKFLOW_PARKED: typeof API.WORKFLOW_PARKED = 'workflow-parked';

const PAGE = 50;
const rule = z.object({ action: z.string(), resource: z.string(), effect: z.enum(['allow', 'deny', 'ask']) });
const ruled = z.object({ permissions: z.array(rule) });
const model = z.object({ id: z.string().min(1), providerID: z.string().min(1), variant: z.string().optional() });
const sessionSchema = z.object({
  id: z.string().min(1),
  agent: z.string().nullish(),
  model: model.nullish(),
  location: z.object({ directory: z.string().min(1) }).nullish(),
  permissions: z.array(rule).optional(),
});
const usageSchema = z.object({
  model: model.omit({ variant: true }).nullish(),
  cost: z.number(),
  tokens: z.object({ input: z.number(), output: z.number(), reasoning: z.number(), cache: z.object({ read: z.number(), write: z.number() }) }),
});
const idleEvent = z.object({
  type: z.literal('session.status'),
  properties: z.object({ sessionID: z.string().min(1), status: z.object({ type: z.literal('idle') }) }),
});

type Rule = z.infer<typeof rule>;
type ModelRef = z.infer<typeof model>;
type RemoteOwner = { hub: string; hubLabel: string };
type Link = { openchamber: Record<string, JsonValue> };
type Input<Name extends 'start' | 'followUp' | 'attach'> = Parameters<WorkflowAgentSessions[Name]>[0];

const readOnly = binding<(agent: Rule[], tools: string[], match: typeof actionMatches) => Rule[]>('workflowRun.readOnly');
const permitted = binding<(rules: Rule[], tools: string[], answerTool?: string) => Rule[]>('workflowRun.permissions');
const modelRef = binding<(value: string) => ModelRef | null>('workflowRun.model');
const link = binding<(run: string, parent: string | null, owner?: RemoteOwner, fence?: string, round?: boolean) => Link>('workflowRun.link');
const unfinished = binding<(records: readonly unknown[]) => boolean>('workflowRun.unfinished');
export const readOnlyAgentRules: typeof API.readOnlyAgentRules = (rules, tools) => readOnly(rules, tools, actionMatches);

const squad = (runId: string | undefined) => runId?.startsWith('pool_') === true;
const sameModel = (a: AgentModelRef, b: ModelRef | null | undefined) =>
  a.providerID === b?.providerID && a.id === b.id && (a.variant ?? null) === (b.variant ?? null);

export const createWorkflowAgentSessions: typeof API.createWorkflowAgentSessions = ({
  recordOutput, sharesFilesystem = () => false, buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink,
  waitForOpenCodeReady = async () => {}, globalEventHub, createClient = OpenCode.make, fetchImpl = fetch, pollMs = 5000,
  getSessionDirectoryCanonicalizer = null, updateSessionMetadata,
}) => {
  const waiters = new Map<string, Set<() => void>>();
  const released = new Set<string>();
  const activity = createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, knownWalkLink });
  const readShell = createShellReader({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs: 10_000 });
  const canonical = (directory: string) => canonicalizeWith(getSessionDirectoryCanonicalizer?.(), directory);
  const origin = () => new URL(buildOpenCodeUrl('/api/info', '')).origin;

  const currentFetch = async (...[input, init]: Parameters<typeof fetch>) => {
    const request = input instanceof Request ? input : null;
    const target = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers ?? request?.headers);
    for (const [name, value] of Object.entries(getOpenCodeAuthHeaders())) headers.set(name, value);
    const url = `${origin()}${target.pathname}${target.search}`;
    return fetchImpl(request ? new Request(url, request) : url, { ...init, headers });
  };
  async function getClient(directory: string) {
    await waitForOpenCodeReady(10_000, 250);
    const headers = { ...getOpenCodeAuthHeaders(), ...(directory && { 'x-opencode-directory': encodeURIComponent(directory) }) };
    return createClient({ baseUrl: origin(), headers, fetch: currentFetch });
  }

  async function postSynthetic(sessionId: string, body: SyntheticMessage) {
    const response = await fetchImpl(buildOpenCodeUrl(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, ''), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return;
    const detail = await response.text().catch(() => '');
    throw Object.assign(new Error(`OpenCode refused the synthetic message with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`),
      { status: response.status });
  }
  const tellPlace = (sessionId: string, directory: string, hubLabel: string) => postSynthetic(sessionId, {
    id: createMessageId(Date.now()), text: remoteChildPlaceNote({ directory, hubLabel }),
    description: "Part of another session's work", metadata: { source: OPERATOR_CHILD_NOTE_SOURCE }, delivery: 'steer', resume: false,
  }).catch((error: Error) => console.warn(`[workflows] could not tell ${sessionId} where it works:`, error.message));

  const wakeAll = (sessionId: string) => { for (const wake of waiters.get(sessionId) ?? []) wake(); };
  const stop = globalEventHub.subscribeEvent(event => {
    for (const payload of event?.translated?.() ?? []) {
      const { data } = idleEvent.safeParse(payload);
      if (data) wakeAll(data.properties.sessionID);
    }
  });
  const pause = (sessionId: string, signal: AbortSignal) => new Promise<void>(resolve => {
    const set = waiters.get(sessionId) ?? new Set<() => void>();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      set.delete(done);
      if (!set.size) waiters.delete(sessionId);
      resolve();
    };
    const timer = setTimeout(done, pollMs);
    timer.unref?.();
    waiters.set(sessionId, set.add(done));
    signal.addEventListener('abort', done, { once: true });
  });

  async function readRecords(client: WorkflowSessionClient, sessionID: string, baselines: (string | null)[] = []) {
    const page = await client.message.list({ sessionID, limit: PAGE, order: 'desc' });
    if (!Array.isArray(page?.data)) return null;
    return withOlderRecords(page, PAGE, baselines, async cursor => {
      const older = await client.message.list({ sessionID, limit: PAGE, cursor });
      return Array.isArray(older?.data) ? older : null;
    });
  }
  function newestIdle(records: readonly unknown[]) {
    for (const record of records) {
      const { data } = recordSchema.safeParse(record);
      if (data?.type === 'idle') return data.id;
    }
    return null;
  }

  async function hasPrompt(directory: string, sessionID: string, messageId: string, afterIdleId: string | null, signal: AbortSignal) {
    const client = await getClient(directory);
    let cursor: string | undefined;
    do {
      const page = await client.message.list({ sessionID, limit: PAGE, ...(cursor ? { cursor } : { order: 'desc' }) }, { signal });
      for (const record of page.data) {
        if (record.id === messageId && record.type === 'user') return true;
        if (record.id === afterIdleId) return false;
      }
      cursor = page.cursor?.next ?? undefined;
    } while (cursor);
    return false;
  }

  async function waitForTurn(client: WorkflowSessionClient, sessionId: string, directory: string, afterIdleId: string | null,
    signal: AbortSignal, turn: TurnAddress): Promise<WorkflowTurnOutcome> {
    const { runId } = turn;
    const observed = isObserved(turn);
    const hold = createTurnHold({ recordOutput, sharesFilesystem, knownWalkLink, getSessionDirectoryCanonicalizer, activity, readShell, postSynthetic, released },
      { client, sessionId, runId, directory, afterIdleId, observation: turn });
    let held = false;
    async function settled() {
      const records = await readRecords(client, sessionId, [afterIdleId]).catch(error => {
        if ((held || (observed && released.has(sessionId))) && isSessionNotFound(error)) throw error;
        return null;
      });
      if (!records) return null;
      const outcome = readDispatchOutcome(records, 0, afterIdleId);
      if (squad(runId) && (!outcome || (unfinished(records) && !released.has(sessionId)))) return hold.cutShort(records);
      if (!outcome) return null;
      const newest = newestIdle(records);
      const idleId = newest && realIdleId(records, newest);
      held = await hold.holds(outcome, idleId, records);
      if (held) {
        turn.observe?.(hold.activity());
        return null;
      }
      if (!idleId || !squad(runId)) return outcome;
      const context = await reportContext(client, sessionId, records, newest ?? idleId, PAGE).catch(() => undefined);
      return { ...outcome, idleId, context, ...(observed && { leftRunning: hold.leftRunning() }) };
    }
    try {
      for (;;) {
        if (signal.aborted) throw new WorkflowAgentStopped();
        const statuses = await activity.fetchActiveSessionStatuses();
        const idle = statuses && !statuses[sessionId];
        const ownWorkOnly = observed && squad(runId) && !released.has(sessionId);
        const working = idle ? !ownWorkOnly && await activity.hasWorkingChildren(sessionId, statuses) : null;
        if (statuses?.[sessionId]) turn.observe?.('active');
        if (working === false) {
          const outcome = await settled();
          if (outcome) return outcome;
        } else {
          hold.reset();
          if (statuses && !statuses[sessionId]) await hold.stopDescendants(statuses);
        }
        await pause(sessionId, signal);
      }
    } finally {
      released.delete(sessionId);
    }
  }

  async function prompt(client: WorkflowSessionClient, sessionId: string, directory: string, text: string, signal: AbortSignal,
    onPrompt: Input<'start'>['onPrompt'], admission: PromptAdmission | undefined, turn: TurnAddress) {
    let afterIdleId = admission?.afterIdleId;
    if (afterIdleId === undefined) {
      const records = await readRecords(client, sessionId);
      if (!records) throw new Error(`Could not read the records of session ${sessionId}`);
      afterIdleId = newestIdle(records);
    }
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
  }

  async function keepReadLimits(client: WorkflowSessionClient, sessionID: string, agentID: string | null | undefined, tools: string[]) {
    if (!await waitForLocationPlugins(client)) throw new Error(LOCATION_PLUGINS_NOT_READY);
    const selected = agentID ? ruled.parse((await client.agent.get({ agentID })).data)
      : z.array(ruled).parse((await client.agent.list()).data)[0];
    if (!selected) throw new Error('OpenCode lists no agent for the read-only session');
    await client.session.update({ sessionID, permissions: readOnlyAgentRules(selected.permissions, tools) });
  }

  async function fork(client: WorkflowSessionClient, input: Input<'start'>, sourceId: string, ref: ModelRef | null, tools: string[]) {
    const { runId = '', signal, agent, title, remoteOwner, parentSessionId, existingForkId } = input;
    const source = sessionSchema.parse(await client.session.get({ sessionID: sourceId }));
    if (signal.aborted) throw new WorkflowAgentStopped();
    const created = sessionSchema.parse(existingForkId
      ? await client.session.get({ sessionID: existingForkId }) : await client.session.fork({ sessionID: sourceId }));
    const sessionID = created.id;
    await input.onSession(sessionID);
    if (signal.aborted) throw new WorkflowAgentStopped();
    const permissions = input.readOnly ? readOnlyAgentRules([], tools) : permitted(source.permissions ?? [], tools, WORKFLOW_ANSWER_TOOL);
    await client.session.update({ sessionID, title, metadata: link(runId, parentSessionId, remoteOwner), permissions });
    const useAgent = agent ?? source.agent;
    if (useAgent && useAgent !== created.agent) await client.session.switchAgent({ sessionID, agent: useAgent });
    const use = ref ?? source.model;
    if (use && !sameModel(use, created.model)) {
      const { variant, ...rest } = use;
      await client.session.switchModel({ sessionID, model: variant === undefined ? rest : { ...rest, variant } });
    }
    if (input.readOnly) await keepReadLimits(client, sessionID, useAgent ?? created.agent, tools);
    if (remoteOwner) await tellPlace(sessionID, created.location?.directory || input.directory, remoteOwner.hubLabel);
    return sessionID;
  }

  async function create(client: WorkflowSessionClient, input: Input<'start'>, ref: ModelRef | null, tools: string[]) {
    const { directory, runId = '', requestId, parentSessionId, approvedRound, remoteOwner, defaults, title, signal } = input;
    const parent = parentSessionId ? sessionSchema.parse(await client.session.get({ sessionID: parentSessionId })) : null;
    const ownPlace = !parent || approvedRound || squad(runId);
    const request: WorkflowSessionRequest = {
      title,
      metadata: link(runId, parentSessionId, remoteOwner, requestId, Boolean(parent && approvedRound)),
      location: { directory: await canonical(ownPlace ? directory : parent.location?.directory || directory) },
    };
    if (!parent && input.createId) request.id = input.createId;
    const agent = input.agent ?? (parent ? undefined : defaults?.agent);
    const use = ref ?? (parent ? parent.model : defaults?.model);
    if (agent) request.agent = agent;
    if (use) request.model = use;
    const permissions = input.readOnly ? readOnlyAgentRules([], tools) : permitted(parent?.permissions ?? [], tools);
    if (!input.readOnly && squad(runId)) request.permissions = workerPermissions(permissions);
    else if (permissions.length) request.permissions = permissions;
    const created = sessionSchema.parse(await client.session.create(request));
    await input.onSession(created.id);
    if (!parent && remoteOwner) {
      await tellPlace(created.id, created.location?.directory || request.location?.directory || directory, remoteOwner.hubLabel);
    }
    if (input.readOnly) await keepReadLimits(client, created.id, created.agent, tools);
    if (signal.aborted) throw new WorkflowAgentStopped();
    return created.id;
  }

  const start = async (input: Input<'start'>) => {
    const { directory, runId = '', forkFromSessionId, text, signal, onPrompt, admission } = input;
    const client = await getClient(directory);
    let tools = input.allowTools ?? [];
    if (squad(runId)) {
      if (forkFromSessionId) throw new OpenChamberControlError('Squad workers need a dedicated session', 400);
      tools = input.readOnly ? workerTools : [];
    }
    const ref = input.model ? modelRef(input.model) : null;
    if (input.model && !ref) {
      throw new OpenChamberControlError(`model must be provider/model or provider/model#variant, got ${input.model}`, 400, { code: 'invalid_workflow_model' });
    }
    const sessionId = forkFromSessionId ? await fork(client, input, forkFromSessionId, ref, tools) : await create(client, input, ref, tools);
    return { sessionId, outcome: await prompt(client, sessionId, directory, text, signal, onPrompt, admission, input) };
  };

  async function claimWorker(client: WorkflowSessionClient, sessionID: string, runId: string, poolFence: string, directory: string) {
    const claim: MetadataDecider = metadata => {
      const owner = metadata?.openchamber;
      if (!isRecord(owner) || owner.kind !== 'workflow-agent' || owner.poolId !== runId) {
        throw new OpenChamberControlError('The worker no longer belongs to this squad', 409, { code: 'workflow_session_gone' });
      }
      return owner.poolFence === poolFence ? null : { openchamber: { poolFence } };
    };
    const { metadata, parentID, permissions = [] } = await client.session.get({ sessionID });
    const owner = metadata?.openchamber;
    const changed = claim(parentID ? undefined : metadata);
    const rules = workerPermissions(permissions);
    if (rules !== permissions) await client.session.update({ sessionID, permissions: rules });
    if (!changed || !isRecord(owner)) return;
    if (updateSessionMetadata) await updateSessionMetadata(sessionID, claim, { directory });
    else await client.session.update({ sessionID, metadata: { ...metadata, openchamber: { ...owner, poolFence } } });
  }

  return {
    start,
    async createSession({ directory, title }) {
      const client = await getClient(directory);
      return sessionSchema.parse(await client.session.create({ title, location: { directory: await canonical(directory) } })).id;
    },
    async followUp(input: Input<'followUp'>) {
      const { runId, requestId, directory, sessionId, text, signal, onPrompt, admission } = input;
      released.delete(sessionId);
      const client = await getClient(directory);
      if (runId && squad(runId) && requestId) await claimWorker(client, sessionId, runId, requestId, directory);
      return prompt(client, sessionId, directory, text, signal, onPrompt, admission, input);
    },
    async attach(input: Input<'attach'>) {
      const { directory, sessionId, afterIdleId, signal } = input;
      return waitForTurn(await getClient(directory), sessionId, directory, afterIdleId, signal, input);
    },
    async interrupt(directory, sessionId) {
      released.add(sessionId);
      wakeAll(sessionId);
      try {
        await (await getClient(directory)).session.interrupt({ sessionID: sessionId });
      } catch (error) {
        console.warn(`[workflows] could not interrupt agent session ${sessionId}:`, hasErrorMessage(error) ? error.message ?? error : error);
      }
    },
    async readUsage({ directory, sessionId }) {
      const client = await getClient(directory);
      const { data } = usageSchema.safeParse(await client.session.get({ sessionID: sessionId }).catch(() => null));
      if (!data) return null;
      const { cost, tokens: { input, output, reasoning, cache } } = data;
      return {
        model: data.model ? `${data.model.providerID}/${data.model.id}` : null,
        usage: { cost, input, output, reasoning, cacheRead: cache.read, cacheWrite: cache.write },
      };
    },
    async sessionGone({ directory, sessionId, signal }) {
      const bounded = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
      let abandon = () => {};
      const abandoned = new Promise<never>((_, reject) => {
        abandon = () => reject(bounded.reason);
        if (bounded.aborted) abandon();
        else bounded.addEventListener('abort', abandon, { once: true });
      });
      try {
        await Promise.race([abandoned, getClient(directory).then(client => client.session.get({ sessionID: sessionId }))]);
        return false;
      } catch (error) {
        return !bounded.aborted && isSessionNotFound(error);
      } finally {
        bounded.removeEventListener('abort', abandon);
      }
    },
    hasPrompt,
    postSynthetic,
    runsCommand: async sessionId => ((await activity.fetchRunningBackgroundJobs(sessionId))?.length ?? 0) > 0,
    runningJobs: activity.fetchRunningBackgroundJobs,
    stop,
  };
};
