import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { automaticTargetError } from '../nodes/agent-target.js';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { JsonValue } from '../shared/json-values.js';
import type { WorkSnapshot } from '../watch/attention.js';
import type { SquadNote } from '../watch/contracts.js';
import { rememberFollowUps } from '../work-board/squad-items.js';
import { WORKFLOW_PARKED } from '../workflows/agent-session.js';
import { agentTurnKey, createWorkflowAgentRouter } from '../workflows/machine-agents.js';
import type { DeliveredTurn, WorkflowTurnOutcome } from '../../../contracts/lib/workflows/contracts.js';
import { capturedArtifacts, captureArtifacts, discardStagedArtifacts } from './artifacts.js';
import { assignment, createInput, enqueueInput, readWorkerReport, type Attempt, type Item, type Pool, type Usage } from './contracts.js';
import { decideForSquad } from './coordinator-decisions.js';
import { checkPlan, coordinatorTask, currentRequest, missingConclusion, NoCoordinatorProgress, startRequest } from './coordinator.js';
import { parseSquadInput } from './input.js';
import { checkWait, observeMember } from './member-wait.js';
import { appendTeamContext } from './messaging.js';
import { shown, shownId, shownNote, storedId } from './names.js';
import { claim, create, eligibleTasks, enqueue, heldResources, mutate, projection, remember, settle } from './queue.js';
import { poolStatus } from './status.js';
import { createPoolStore, type PoolPlan } from './store.js';
import { createSupervision, recordReport } from './supervision.js';
import { batchId, batchResult, rememberEndings, taskEnding } from './task-ending.js';
import { createWorkerAccess } from './worker-access.js';
import type * as API from '../../../contracts/lib/pools/runtime.js';

type Runtime = ReturnType<typeof API.createPoolRuntime>;
type Remote = NonNullable<Parameters<Runtime['workerAction']>[4]>;
type Store = ReturnType<typeof createPoolStore>;
type Report = ReturnType<typeof readWorkerReport>;
const ports = { OpenChamberControlError, agentTurnKey, appendTeamContext, batchId, batchResult, checkPlan, checkWait, claim, decideForSquad,
  eligibleTasks, enqueue, heldResources, missingConclusion, mutate, observeMember, recordReport, remember, rememberEndings, settle,
  shownId, shownNote, startRequest, storedId, taskEnding };
type Ports = typeof ports;
type Incoming = { session: string; remote: Remote | undefined; fence: string; reportId: string | undefined; help: Report['help'];
  artifacts: Report['artifacts']; body: Omit<Report, 'help' | 'artifacts'>; capture: () => string[] };
type Result = { text: string; error: string | undefined; idleId?: string | undefined; context?: string | undefined; leftRunning?: string[] | undefined };
type Change = { action: string; created: boolean; request: z.infer<typeof assignment> | undefined; answer: { answer: string } | undefined;
  added: string[]; batch: number; elsewhere: typeof elsewhere; body: () => JsonValue | undefined };
type Hooks = { pid: number; enabled: boolean; live: Map<string, AbortController>; elsewhere: typeof elsewhere; later: () => void;
  settle: () => void; discard: (pool: Pool) => boolean; facts: (pool: Pool) => () => ReturnType<Store['latest']>; save: (pool: Pool) => void };
const receive = binding<(api: Ports, store: Store, pool: Pool, input: Incoming) => boolean | 'duplicate'>('squadPool.receive');
const reject = binding<(api: Ports, pool: Pool, fence: string | undefined) => boolean>('squadPool.rejected');
const acceptTurn = binding<(api: Ports, pool: Pool, turn: DeliveredTurn) => boolean>('squadPool.acceptTurn');
const output = binding<(pool: Pool, session: string, job: string, at: number, remote?: Remote) => boolean>('squadPool.output');
const observe = binding<(api: Ports, pool: Pool, session: string, next: 'active' | 'idle' | 'job', remote: Remote) => boolean>('squadPool.observeRemote');
const finish = binding<(api: Ports, store: Store, pool: Pool, fence: string, result: Result, usage: Usage | null) => boolean>('squadPool.finishRun');
const change = binding<(api: Ports, store: Store, pool: Pool, input: Change) => void>('squadPool.execute');
const leadNote = binding<(api: Ports, pool: Pool, note: Pool['outbox'][number]) => SquadNote>('squadPool.leadNote');
const select = binding<(api: Ports, store: Store, hooks: Hooks) => Pool[]>('squadPool.schedule');
const report = binding<(api: Ports, pool: Pool, wanted: string[], out: WorkSnapshot) => void>('squadPool.work');

const usageTimeout = 15_000;
const workerActions = new Set(['squad.knowledge', 'squad.message', 'squad.messages', 'squad.status', 'squad.result', 'report.send']);
const absent = z.object({ code: z.literal('ESRCH') });
const deleted = z.object({ status: z.literal(404) });
const fields = z.record(z.string(), z.unknown());
const optional = z.string().optional();
const shortAnswer = z.strictObject({ answer: z.string() });
const reason = (cause: unknown) => cause instanceof Error ? cause.message : 'Squad operation failed';
function elsewhere({ pid }: { pid?: number | undefined }) {
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) { return !absent.safeParse(error).success; }
}

export const createPoolRuntime: typeof API.createPoolRuntime = options => {
  const store = createPoolStore(options.dataDir);
  const agents = createWorkflowAgentRouter(options);
  const live = new Map<string, AbortController>();
  const delivering = new Set<string>();
  const rotated = new Set<string>();
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const list = store.owned;
  const attemptOf = (id: string, fence: string) => store.get(id)?.tasks.find(task => task.attempt?.fence === fence)?.attempt;
  function readable(id: string, failed?: () => void) {
    try {
      return store.get(id);
    } catch (error) {
      console.warn(`[pools] could not read squad ${id}:`, error instanceof Error ? error.message.slice(0, 300) : error);
      failed?.();
      return null;
    }
  }
  const followUpsIn = rememberFollowUps(id => readable(id));
  function later() {
    if (retry || closed) return;
    retry = setTimeout(() => { retry = undefined; wake(); }, 10_000);
    retry.unref?.();
  }
  function update(id: string, apply: (pool: Pool) => boolean) {
    if (closed) return false;
    const saved = store.transaction(save => {
      const pool = store.get(id);
      if (!pool || !apply(pool)) return;
      supervision.checkpoint(pool);
      rememberEndings(pool);
      save(pool);
      return { owner: pool.owner, summary: projection(pool) };
    });
    if (saved) options.changed(saved.owner, saved.summary);
    return Boolean(saved);
  }
  const supervision = createSupervision({ update, wake, events: options.events, runsCommand: options.local.runsCommand,
    unanswered: options.unanswered, interrupt: agents.interrupt });

  async function deliver(pool: Pool, note: Pool['outbox'][number]) {
    if (note.stoppingSquad && store.get(note.stoppingSquad)?.state === 'stopping') return later();
    let id = note.id;
    if (delivering.has(id)) return;
    const reserved = [id];
    delivering.add(id);
    try {
      try {
        const entry = leadNote(ports, pool, note);
        const queued = () => !closed && Boolean(store.get(pool.poolId)?.outbox.some(row => row.id === id));
        const outcome = await options.collect?.(pool.owner, entry) ? 'sent' : await sendSyntheticWithConflictRecovery(id, {
          isCurrent: queued,
          async send(messageID) {
            if (entry.pending && await options.ownerBusy?.(pool.owner)) {
              later();
              return false;
            }
            if (!queued()) return false;
            await options.postSynthetic(pool.owner, {
              id: messageID, description: 'Squad', text: entry.text, delivery: 'steer', resume: true,
              metadata: { source: 'openchamber-pool', poolId: pool.poolId, kind: note.kind },
            });
          },
          rotateId: rotated.has(id) ? undefined : async conflicting => {
            const next = createMessageId(Date.now());
            reserved.push(next);
            delivering.add(next);
            if (!update(pool.poolId, current => {
              const target = current.outbox.find(row => row.id === conflicting);
              if (target) target.id = next;
              return Boolean(target);
            })) return null;
            rotated.delete(conflicting);
            rotated.add(next);
            id = next;
            return next;
          },
          onConflict: event => console.warn(formatSyntheticConflictWarning('pools', { sessionID: pool.owner, entityId: pool.poolId }, event)),
        });
        if (outcome === 'aborted') return;
      } catch (error) {
        if (!deleted.safeParse(error).success) throw error;
      }
      rotated.delete(id);
      update(pool.poolId, current => {
        current.outbox = current.outbox.filter(row => row.id !== id);
        return true;
      });
    } catch {
      later();
    } finally {
      for (const key of reserved) delivering.delete(key);
    }
  }

  function run(pool: Pool, item: Item, attempt: Attempt) {
    const { fence, profile, prompt } = attempt;
    const { poolId, owner, directory } = pool;
    const coordinator = item === coordinatorTask(pool);
    const controller = new AbortController();
    const { signal } = controller;
    let usage: Usage | null = null;
    live.set(fence, controller);
    supervision.watch(poolId, attempt);
    function checkpoint(patch: Partial<Attempt>) {
      if (!update(poolId, state => {
        const claimed = state.tasks.find(task => task.attempt?.fence === fence)?.attempt;
        if (claimed) Object.assign(claimed, patch);
        return Boolean(claimed);
      })) throw new Error('Claim no longer active');
      Object.assign(attempt, patch);
      supervision.watch(poolId, attempt);
    }
    const complete = (result: Result) => update(poolId, state => finish(ports, store, state, fence, result, usage));
    async function readSpend() {
      const { sessionId, placed } = attempt;
      const claimed = attemptOf(poolId, fence);
      if (!sessionId || !store.get(poolId) || claimed?.delivered) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>(resolve => { timer = setTimeout(resolve, usageTimeout, null); });
      const read = agents.readUsage({ directory: placed?.directory ?? directory, sessionId }).catch(() => null);
      usage = (await Promise.race([read, timeout]))?.usage ?? null;
      clearTimeout(timer);
    }
    async function execute() {
      const target = attempt.admitted && attempt.sessionId ? undefined : profile.target;
      if (target?.kind === 'auto') throw new Error(`${automaticTargetError} Change target for role ${profile.name} with squad.configure.`);
      if ((pool.state === 'stopping' || attempt.resolution) && !attempt.sessionId && !attempt.placed) throw new Error('Stopped before dispatch');
      let activity = attempt.jobRunning ? 'job' : attempt.idleSince !== undefined ? 'idle' : 'active';
      const common = {
        coordinator, runId: poolId, agentKey: item.key, requestId: fence, signal,
        parked(ids: string[]) {
          const parked = attemptOf(poolId, fence)?.parked;
          return ids.length ? Boolean(parked) : parked !== undefined;
        },
        reported() {
          const claimed = attemptOf(poolId, fence);
          return Boolean(claimed?.report || (coordinator && claimed?.updates?.at(-1)?.state === 'waiting'));
        },
        observe(next: 'active' | 'idle' | 'job') {
          if (next === activity || closed) return;
          activity = next;
          if (update(poolId, state => {
            const claimed = state.tasks.find(task => task.attempt?.fence === fence)?.attempt;
            return !!claimed && observeMember(claimed, next);
          })) wake();
        },
        readDelivered(sessionId: string, idle: string | null) {
          const delivered = attemptOf(poolId, fence)?.delivered;
          return delivered?.turn === agentTurnKey(sessionId, idle) ? delivered.outcome : undefined;
        },
      };
      const afterIdleId = attempt.afterIdleId ?? null;
      const rules = await options.team?.readTeamRules(owner).catch(() => undefined);
      const team = { authority: [pool.authority, item.authority].filter(Boolean).join('\n'), rules: rules === undefined ? undefined : rules ?? '' };
      const admission = {
        id: `msg_${fence.replaceAll('-', '')}`, afterIdleId, team,
        async beforePrompt() {
          if (attempt.sessionId && options.team && !await options.team.syncTeam(attempt.sessionId, directory, { owner, ...team })) {
            throw new Error('Could not update the worker’s instructions before starting the task');
          }
        },
      };
      const onPrompt = (idle: string | null) => {
        checkpoint({ admitted: true, afterIdleId: idle ?? undefined, progressAt: Date.now() });
        supervision.reported(fence);
        wake();
      };
      if (attempt.sessionId && (attempt.admitted || !attempt.placed || afterIdleId)) {
        const request = { ...common, directory: attempt.placed?.directory ?? directory, sessionId: attempt.sessionId };
        if (await agents.sessionGone(request)) throw new Error('Worker session was deleted');
        return attempt.admitted ? agents.attach({ ...request, afterIdleId }) : agents.followUp({ ...request, admission, onPrompt, text: prompt });
      }
      const started = await agents.start({
        ...common, directory, parentSessionId: owner, title: `Squad: ${item.title ?? attempt.worker ?? item.key}`, agent: 'build',
        model: profile.model, target, placement: attempt.placed, text: prompt, admission, readOnly: Boolean(item.replyTo), onPrompt,
        onPlaced: async placed => checkpoint({ placed }),
        onSession(sessionId) {
          const existing = attemptOf(poolId, fence)?.sessionId;
          if (existing && existing !== sessionId) throw new Error('Worker session differs from the admission receipt');
          checkpoint({ sessionId });
        },
      });
      return started.outcome;
    }
    void execute().finally(() => closed ? undefined : readSpend().catch(() => undefined)).catch((error): WorkflowTurnOutcome => ({
      state: 'error', text: '', errorMessage: reason(error) || 'Worker failed',
    })).then((result: WorkflowTurnOutcome & Pick<Result, 'leftRunning'>) => {
      if (closed) return;
      const finishing = attemptOf(poolId, fence)?.resolution?.decision === 'finish';
      complete({ ...result, error: finishing || result.state === 'completed' ? undefined : result.errorMessage || result.state });
    }).catch(error => {
      if (!closed) complete({ text: '', error: reason(error) || 'Worker failed' });
    }).catch(() => later()).finally(() => {
      supervision.stop(fence);
      live.delete(fence);
      if (!closed) wake();
    });
  }

  function status(pool: Pool, plans: PoolPlan[]) {
    supervision.checkpoint(pool);
    return poolStatus(pool, plans, options.usageOf ?? (() => null), Date.now());
  }
  const access = createWorkerAccess({ store, wake, status, enabled: options.enabled, changed: options.changed,
    postSynthetic: options.postSynthetic, machines: options.machines });
  function withStatus(rows: ReturnType<typeof list>, unread?: string[]) {
    const plans = rows.length ? store.plans() : [];
    return rows.flatMap(({ poolId, title }) => {
      const pool = readable(poolId, () => unread?.push(title ?? shownId(poolId)));
      return pool ? [{ pool, status: status(pool, plans) }] : [];
    });
  }

  function schedule(enabled: boolean) {
    if (closed) return;
    const active = store.transaction(save => select(ports, store, {
      enabled, elsewhere, later, live, pid: process.pid, save: pool => { save(pool); }, discard: supervision.discardStale,
      facts: pool => () => store.latest(pool.poolId),
      settle() { settling ??= setTimeout(() => { settling = undefined; wake(); }, 250); },
    }));
    for (const pool of active) {
      let started = false;
      for (const item of pool.tasks) {
        const { attempt } = item;
        if (!attempt) continue;
        const { fence, sessionId, placed } = attempt;
        const stopping = pool.state === 'stopping' || Boolean(attempt.resolution);
        if (!live.has(fence) && (enabled || attempt.admitted || stopping)) {
          run(pool, item, attempt);
          started = true;
        }
        if (!stopping) continue;
        later();
        const silent = placed && !attempt.admitted && !attempt.report && !attempt.delivered;
        if (pool.state === 'stopping' ? !sessionId || silent : !sessionId && !placed) live.get(fence)?.abort();
        else if (sessionId) void agents.interrupt(placed?.directory ?? pool.directory, sessionId);
      }
      if (started) options.changed(pool.owner, projection(pool));
      if (enabled) access.flush(pool);
      for (const note of pool.outbox) void deliver(pool, note);
    }
  }
  function wake() {
    if (closed || !store.exists()) return;
    void options.enabled().then(schedule).catch(error => {
      console.warn('[squad] Could not schedule:', reason(error));
      later();
    });
  }

  function receiveReport(session: string, id: string, input: Report, remote?: Remote, poolFence?: string, poolReportId?: string) {
    const { artifacts, help, ...body } = input;
    const fence = remote?.fence ?? z.string().min(1).parse(poolFence);
    const reportId = z.string().min(1).max(512).optional().parse(remote?.reportId ?? poolReportId);
    let duplicate = false;
    const accepted = update(id, pool => {
      const result = receive(ports, store, pool, { session, remote, fence, reportId, help, artifacts, body,
        capture: () => remote ? capturedArtifacts.parse(remote.captured) : captureArtifacts(fence, artifacts ?? []) });
      duplicate = result === 'duplicate';
      return result === true;
    });
    if (duplicate) return { accepted: true };
    if (!accepted) throw new OpenChamberControlError('Only the active worker may report for this attempt', 403);
    supervision.reported(fence);
    if (body.state === 'needs-decision' || body.state === 'waiting') wake();
    if (!remote && artifacts?.length) discardStagedArtifacts(fence, artifacts);
    return { accepted: true };
  }
  const workerAction: Runtime['workerAction'] = (session, id, action, raw, remote, poolFence, poolReportId) => {
    if (action !== 'report.send') return access.workerAction(session, id, action, raw, remote, poolFence);
    try {
      return receiveReport(session, id, readWorkerReport(raw), remote, poolFence, poolReportId);
    } catch (error) {
      if (error instanceof NoCoordinatorProgress) update(id, pool => reject(ports, pool, remote?.fence ?? poolFence));
      throw error;
    }
  };

  function creation({ squad }: API.SquadInput, owner: string) {
    const spec = fields.parse(squad ?? {});
    if (spec.outcome !== undefined) {
      if (spec.goal !== undefined) throw new OpenChamberControlError('Give only one goal. For manual tasks keep squad.goal and omit the top-level outcome and authority.', 400);
      if (!spec.authority) throw new OpenChamberControlError('Give outcome and authority together.', 400);
      spec.goal = spec.outcome;
      delete spec.outcome;
    }
    spec.approvedModels ??= store.approval(owner);
    if (!spec.approvedModels) throw new OpenChamberControlError('Include approvedModels: no single approved set is recorded for this lead.', 400);
    return spec;
  }
  async function requireCoordinator(pool: Pool) {
    const target = pool.roles.find(role => role.name === 'coordinator')?.target;
    const node = parseNodeKey(pool.directory)?.nodeId ?? (target?.kind === 'node' ? target.node : undefined);
    if (!node) return;
    const port = options.machines();
    if (!port?.requireCoordinator) throw new Error(`Cannot check Squad coordinator support on ${node}. Update OpenChamber and reconnect.`);
    await port.requireCoordinator(node);
  }

  const executeAction: Runtime['executeAction'] = async (action, input, owner, bindWake) => {
    if (!owner || !await options.enabled()) throw new OpenChamberControlError('A squad needs an enabled control tool and a calling session', 403);
    const id = () => storedId(z.string().min(1).parse(input.squadId));
    if (workerActions.has(action)) {
      return workerAction(owner, id(), action, z.json().parse(input.squad ?? {}), undefined, optional.parse(input.poolFence), optional.parse(input.poolReportId));
    }
    if (input.poolFence !== undefined) throw new OpenChamberControlError('Only the owner can manage this squad', 403);
    if (action === 'squad.list') return list(owner).map(shown);
    const directory = await options.ownerDirectory(owner);
    const owned = () => {
      const pool = store.get(id());
      if (!pool || pool.owner !== owner) throw new OpenChamberControlError('Squad not found for this owner', 404);
      return pool;
    };
    const created = action === 'squad.create' ? create(owner, directory, parseSquadInput(action, createInput, creation(input, owner))) : undefined;
    if (created?.requests) await requireCoordinator(created);
    const previous = action === 'squad.enqueue' ? owned() : undefined;
    if (action === 'squad.resume' && bindWake) {
      const stopped = owned();
      const waiting = currentRequest(stopped);
      if (stopped.state === 'stopped' && waiting) bindWake(batchId(stopped.poolId, waiting.batch));
    }
    const request = previous?.requests && !z.object({ tasks: z.array(z.unknown()) }).safeParse(input.squad).success
      ? parseSquadInput(action, assignment, { authority: previous.authority, ...fields.parse(input.squad) }) : undefined;
    const next = previous?.requests && batchId(previous.poolId, previous.requests.length + 1);
    if (request && next) bindWake?.(next);
    const existing = new Set(previous?.tasks.map(task => task.key));
    const added = created?.tasks.map(task => task.key) ?? (previous && !request
      ? parseSquadInput(action, enqueueInput, input.squad).tasks.map(task => task.key).filter(key => !existing.has(key)) : []);
    const batch = previous ? Math.max(0, ...previous.tasks.map(task => task.batch ?? 1)) + 1 : 1;
    if (added.length && !next) bindWake?.(batchId(created?.poolId ?? id(), batch));
    if (added.length && next && previous && !currentRequest(previous)) bindWake?.(next);
    const result = store.transaction(save => {
      const pool = created ?? owned();
      change(ports, store, pool, { action, request, added, batch, elsewhere, created: Boolean(created), answer: shortAnswer.safeParse(input.squad).data,
        body: () => z.json().optional().parse(input.squad) });
      save(pool);
      return projection(pool);
    });
    options.changed(owner, result);
    wake();
    return shown(result);
  };

  return {
    list, executeAction, workerAction, wake, details: store.details,
    openStatuses: owner => withStatus(list(owner).filter(({ state }) => state !== 'done' && state !== 'stopped')).map(row => row.status),
    squads(owner, id) {
      const all = list(owner);
      const unread: string[] = [];
      const squads = withStatus(all.filter(row => id ? row.poolId === id : row.closedAt === undefined), unread);
      return { squads, unread, followUps: new Set(all.flatMap(followUpsIn)),
        closedTasks: all.reduce((sum, { done, closedAt }) => sum + (closedAt === undefined ? 0 : done), 0) };
    },
    async receiveAgentTurn(turn) {
      const accepted = update(turn.runId, pool => acceptTurn(ports, pool, turn));
      if (accepted) agents.takeTurn?.(turn.nodeId, turn.turn);
      return accepted;
    },
    nodes: () => store.plans().flatMap(plan => plan.workers.flatMap(({ machine }) => machine?.nodeId ?? [])),
    executing: id => store.plans(id).flatMap(plan => plan.workers.flatMap(({ fence, sessionId, machine }) => live.has(fence) ? [{ sessionId, machine }] : [])),
    work(owner, requested) {
      const result: WorkSnapshot = { busy: false, completed: [] };
      for (const { poolId, state } of list(owner)) {
        const squad = shownId(poolId);
        const wanted = requested.filter(item => item.startsWith(`${squad}/`) || item.startsWith(`${squad}#`));
        if (!wanted.length && (state === 'done' || state === 'stopped')) continue;
        const pool = store.get(poolId);
        if (!pool) throw new Error('Squad state unavailable');
        report(ports, pool, wanted, result);
      }
      return result;
    },
    recordOutput(id, session, jobId, at, remote) { update(id, pool => output(pool, session, jobId, at, remote)); },
    observeRemote(id, session, next, remote) { if (update(id, pool => observe(ports, pool, session, next, remote))) wake(); },
    coordinating(id, session) {
      const pool = store.get(id);
      return pool && coordinatorTask(pool)?.attempt?.sessionId === session;
    },
    shutdown() {
      closed = true;
      rotated.clear();
      access.shutdown();
      clearTimeout(retry);
      clearTimeout(settling);
      for (const controller of live.values()) controller.abort(WORKFLOW_PARKED);
      if (store.exists()) store.transaction(save => {
        for (const pool of store.active()) if (pool.pid === process.pid) {
          supervision.checkpoint(pool);
          delete pool.pid;
          save(pool);
        }
      });
      supervision.shutdown();
      store.close();
    },
  };
};
