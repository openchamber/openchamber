import { rememberFollowUps } from '../work-board/squad-items.js';
import { z } from 'zod';
import { assertArea, createAreaMaps, type AreaMaps, type AttachedMaps } from '../area-maps/runtime.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { JsonValue } from '../shared/json-values.js';
import { WORKFLOW_PARKED } from '../workflows/agent-session.js';
import type { DeliveredTurn, SyntheticMessage, WorkflowAgentSessions, WorkflowTurnOutcome } from '../workflows/contracts.js';
import { agentTurnKey, createWorkflowAgentRouter, type MachineAgentPort } from '../workflows/machine-agents.js';
import { createInput, readWorkerReport, type Attempt, type Item, type Pool, type Report, type Usage } from './contracts.js';
import { claim, create, eligibleTasks, enqueue, heldResources, mutate, projection, resourcesFor, settle, validateReport } from './queue.js';
import { parseSquadInput } from './input.js';
import { createWorkerAccess } from './worker-access.js';
import { captureArtifacts, capturedArtifacts, discardStagedArtifacts } from './artifacts.js';
import { landingNote } from '../landing/submit.js';
import { createSquadBudgets } from './budget.js';
import { createSquadLandings, type LandingPort, type Submission } from './landing.js';
import type { SquadNote } from '../watch/contracts.js';
import { shown, shownId, shownNote, storedId } from './names.js';
import { poolStatus, type UsageOf } from './status.js';
import { createPoolStore, type PoolPlan } from './store.js';
import { areasNamed, areaKey, prepareAreas } from './areas.js';
import { createSupervision, recordReport, type PoolEvents } from './supervision.js';

interface Options {
  dataDir: string;
  areaMaps?: AreaMaps | undefined;
  local: WorkflowAgentSessions;
  machines: () => MachineAgentPort | null;
  postSynthetic: (session: string, body: SyntheticMessage) => Promise<void>;
  collect?: ((owner: string, note: SquadNote) => Promise<boolean>) | undefined;
  enabled: () => Promise<boolean>;
  changed: (owner: string, pool: ReturnType<typeof projection>) => void;
  ownerDirectory: (session: string) => Promise<string>;
  usageOf?: UsageOf | undefined;
  events?: PoolEvents | undefined;
  landings?: (() => LandingPort | undefined) | undefined;
  mayStart?: ((directory: string) => boolean) | undefined;
}

const USAGE_TIMEOUT_MS = 15_000;
const MAX_UPDATE_BYTES = 256 * 1024;
type Remote = { nodeId: string; key: string; fence: string; captured?: ReturnType<typeof captureArtifacts> | undefined; reportId?: string | undefined };
const reason = (cause: unknown) => cause instanceof Error ? cause.message : 'Squad operation failed';
function elsewhere(pool: { pid?: number | undefined }) {
  if (!pool.pid || pool.pid === process.pid) return false;
  try {
    process.kill(pool.pid, 0);
    return true;
  } catch (error) {
    return !z.object({ code: z.literal('ESRCH') }).safeParse(error).success;
  }
}

export function createPoolRuntime(options: Options) {
  const store = createPoolStore(options.dataDir);
  const { areaMaps = createAreaMaps({ dataDir: options.dataDir }) } = options;
  const agents = createWorkflowAgentRouter(options);
  const live = new Map<string, AbortController>();
  const delivering = new Set<string>();
  const submitting = new Map<symbol, string | undefined>();
  const rotatedNotes = new Set<string>();
  let closed = false;
  let preparing = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const list = store.owned;
  const followUpsIn = rememberFollowUps(store.get);
  function later() {
    if (retry || closed) return;
    retry = setTimeout(() => { retry = undefined; wake(); }, 10000);
    retry.unref?.();
  }

  function update(id: string, change: (pool: Pool) => boolean) {
    if (closed) return false;
    const owner = store.transaction(save => {
      const pool = store.get(id);
      if (!pool || !change(pool)) return;
      supervision.checkpoint(pool);
      save(pool);
      return { id: pool.owner, summary: projection(pool) };
    });
    if (owner) options.changed(owner.id, owner.summary);
    return Boolean(owner);
  }

  const landings = createSquadLandings({ port: () => options.landings?.(), get: store.get, finishedSince: store.finishedSince, update, wake });
  const budgets = createSquadBudgets({ store, agents, usageOf: (id, node) => options.usageOf?.(id, node) ?? null, isSubmitting: (fence) => [...submitting.values()].includes(fence), update, wake });
  const supervision = createSupervision({ update, wake, events: options.events, runsCommand: options.local.runsCommand });

  async function deliver(pool: Pool, note: Pool['outbox'][number]) {
    let currentId = note.id;
    if (delivering.has(currentId)) return;
    const reserved = [currentId];
    delivering.add(currentId);
    try {
      try {
        const { kind } = note;
        const collected = kind !== 'question' && await options.collect?.(pool.owner, { id: note.id, squad: shownId(pool.poolId), kind, text: shownNote(note.text), quiet: note.quiet });
        const outcome = collected ? 'sent' : await sendSyntheticWithConflictRecovery(currentId, {
          isCurrent: () => !closed && Boolean(store.get(pool.poolId)?.outbox.some(n => n.id === currentId)),
          send: (id) => options.postSynthetic(pool.owner, {
            id, description: 'Squad', text: shownNote(note.text), delivery: 'steer', resume: true,
            metadata: { source: 'openchamber-pool', poolId: pool.poolId, kind: note.kind },
          }),
          rotateId: rotatedNotes.has(currentId) ? undefined : async (conflictingId) => {
            const nextId = createMessageId(Date.now());
            reserved.push(nextId);
            delivering.add(nextId);
            const rotated = update(pool.poolId, current => {
              const target = current.outbox.find(n => n.id === conflictingId);
              if (!target) return false;
              target.id = nextId;
              return true;
            });
            if (!rotated) return null;
            rotatedNotes.delete(conflictingId);
            rotatedNotes.add(nextId);
            currentId = nextId;
            return nextId;
          },
          onConflict: (event) => console.warn(formatSyntheticConflictWarning('pools', { sessionID: pool.owner, entityId: pool.poolId }, event)),
        });
        if (outcome === 'aborted') return;
      } catch (error) {
        if (!z.object({ status: z.literal(404) }).safeParse(error).success) throw error;
      }
      rotatedNotes.delete(currentId);
      update(pool.poolId, current => {
        current.outbox = current.outbox.filter(n => n.id !== currentId);
        return true;
      });
    } catch {
      later();
    } finally {
      for (const id of reserved) delivering.delete(id);
    }
  }

  function run(pool: Pool, item: Item, attempt: Attempt) {
    const { fence, profile, prompt } = attempt;
    const { poolId, owner, directory } = pool;
    const controller = new AbortController();
    const { signal } = controller;
    live.set(fence, controller);
    supervision.watch(poolId, attempt);
    const current = (state: Pool) => state.tasks.find(t => t.attempt?.fence === fence);
    const checkpoint = (patch: Partial<Attempt>) => {
      if (!update(poolId, state => {
        const task = current(state);
        if (!task?.attempt) return false;
        Object.assign(task.attempt, patch);
        return true;
      })) throw new Error('Claim no longer active');
      Object.assign(attempt, patch);
      supervision.watch(poolId, attempt);
    };
    const lastSeen = ({ attempt: ended }: Item): Usage | null => {
      const seen = ended?.sessionId ? budgets.usage(ended.sessionId, ended.placed?.nodeId ?? null) : null;
      return seen?.tokens === undefined ? null : { input: seen.tokens, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: seen.cost ?? 0 };
    };
    const complete = (text: string, error?: string, idleId?: string, context?: string) => update(poolId, state => {
      const task = current(state);
      if (!task) return false;
      const delivered = task.attempt?.delivered;
      state.outbox = state.outbox.filter(note => note.kind !== 'stall' || note.key !== task.key);
      settle(state, task, text, error, (delivered ? delivered.usage : usage) ?? lastSeen(task), idleId, context);
      if (!error) checkLinks(state);
      return true;
    });
    let usage: Usage | null = null;
    const readSpend = async () => {
      const { sessionId, placed } = attempt;
      const state = store.get(poolId);
      if (!sessionId || !state || current(state)?.attempt?.delivered) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>(resolve => { timer = setTimeout(resolve, USAGE_TIMEOUT_MS, null); });
      const read = agents.readUsage({ directory: placed?.directory ?? directory, sessionId }).catch(() => null);
      usage = (await Promise.race([read, timeout]))?.usage ?? null;
      clearTimeout(timer);
    };
    const execute = async () => {
      if ((pool.state === 'stopping' || attempt.resolution) && !attempt.sessionId && !attempt.placed) throw new Error('Stopped before dispatch');
      const common = {
        runId: poolId, agentKey: item.key, requestId: fence, signal,
        readDelivered(sessionId: string, idle: string | null) {
          const state = store.get(poolId);
          const delivered = state && current(state)?.attempt?.delivered;
          return delivered?.turn === agentTurnKey(sessionId, idle) ? delivered.outcome : undefined;
        },
      };
      const afterIdleId = attempt.afterIdleId ?? null;
      const admission = { id: `msg_${fence.replaceAll('-', '')}`, afterIdleId, beforePrompt: async () => {} };
      const onPrompt = (idle: string | null) => {
        checkpoint({ admitted: true, afterIdleId: idle ?? undefined, progressAt: Date.now() });
        supervision.reported(fence);
        wake();
      };
      if (attempt.sessionId && (attempt.admitted || !attempt.placed || afterIdleId)) {
        const request = { ...common, directory: attempt.placed?.directory ?? directory, sessionId: attempt.sessionId };
        if (await agents.sessionGone(request)) throw new Error('Worker session was deleted');
        if (attempt.admitted) {
          const reported = () => {
            const state = store.get(poolId);
            return Boolean(state && current(state)?.attempt?.report);
          };
          return agents.attach({ ...request, afterIdleId, reported });
        }
        return agents.followUp({ ...request, admission, onPrompt, text: prompt });
      }
      const started = await agents.start({
        ...common, directory, parentSessionId: owner, title: `Squad: ${attempt.worker ?? item.title ?? item.key}`, agent: 'build',
        model: profile.model, target: profile.target, placement: attempt.placed, text: prompt, admission, readOnly: Boolean(item.replyTo),
        onPlaced: async placed => checkpoint({ placed }),
        onSession: sessionId => {
          const state = store.get(poolId);
          const existing = state && current(state)?.attempt?.sessionId;
          if (existing && existing !== sessionId) throw new Error('Worker session differs from the admission receipt');
          checkpoint({ sessionId });
        }, onPrompt,
      });
      return started.outcome;
    };
    const settled = execute().finally(() => closed ? undefined : readSpend().catch(() => undefined));
    void settled.catch((error): WorkflowTurnOutcome => ({ state: 'error', text: '', errorMessage: reason(error) || 'Worker failed' })).then(result => {
      if (closed) return;
      const state = store.get(poolId);
      const finishing = state && current(state)?.attempt?.resolution?.decision === 'finish';
      complete(result.text, finishing || result.state === 'completed' ? undefined : result.errorMessage || result.state, result.idleId, result.context);
    }).catch(error => {
      if (!closed) complete('', reason(error) || 'Worker failed');
    }).catch(() => later()).finally(() => {
      supervision.stop(fence);
      live.delete(fence);
      if (!closed) wake();
    });
  }

  const status = (pool: Pool, plans: PoolPlan[]) => {
    supervision.checkpoint(pool);
    return poolStatus(pool, plans, budgets.usage, Date.now());
  };
  const access = createWorkerAccess({ store, wake, status, enabled: options.enabled, changed: options.changed, postSynthetic: options.postSynthetic, machines: options.machines });
  function withStatus(squads: ReturnType<typeof list>) {
    const plans = squads.length ? store.plans() : [];
    return squads.flatMap(({ poolId }) => {
      const pool = store.get(poolId);
      return pool ? [{ pool, status: status(pool, plans) }] : [];
    });
  }
  const openStatuses = (owner: string) => withStatus(list(owner).filter(({ state }) => state !== 'done' && state !== 'stopped')).map((squad) => squad.status);
  function squads(owner: string, id?: string) {
    const all = list(owner);
    const wanted = all.filter(({ poolId, closedAt }) => (id ? poolId === id : closedAt === undefined));
    return { squads: withStatus(wanted), followUps: new Set(all.flatMap(followUpsIn)), closed: all.filter(({ closedAt }) => closedAt !== undefined), closedTasks: all.reduce((sum, { done, closedAt }) => sum + (closedAt === undefined ? 0 : done), 0) };
  }

  function schedule(enabled: boolean, maps: ReadonlyMap<string, AttachedMaps>) {
    if (closed) return false;
    const unprepared = new Set<Pool>();
    const active = store.transaction(save => {
      const plans = store.plans();
      const held = heldResources(plans);
      const ours: Pool[] = [];
      const changed = new Set<Pool>();
      for (const plan of plans) {
        if (elsewhere(plan)) {
          later();
          continue;
        }
        if (plan.pid === process.pid && !plan.stopping && !plan.delivery && !(enabled && plan.ready)
          && !plan.workers.some(worker => !live.has(worker.fence) && (worker.admitted || enabled))) continue;
        const pool = store.get(plan.id);
        if (!pool) continue;
        ours.push(pool);
        if (supervision.discardStale(pool) || pool.pid !== process.pid) changed.add(pool);
        pool.pid = process.pid;
      }
      if (enabled) {
        const candidates = ours.flatMap(pool => [...eligibleTasks(pool, held)].map(({ item, profile }) => ({ pool, item, profile })));
        candidates.sort((a, b) => (a.item.queuedAt ?? 0) - (b.item.queuedAt ?? 0));
        for (const { pool, item, profile } of candidates) {
          if (unprepared.has(pool) || (item.attempts === 0 && !item.verifies && !item.replyTo && options.mayStart?.(pool.directory) === false)) continue;
          const map = item.area?.length ? maps.get(areaKey(pool, item, profile)) : undefined;
          if (item.area?.length && !map) {
            unprepared.add(pool);
            continue;
          }
          if (!claim(pool, held, () => store.latest(pool.poolId, map?.terms), item, map?.text)) continue;
          if (item.attempt) item.attempt.reportRequired = true;
          changed.add(pool);
          for (const id of resourcesFor(item)) held.set(id, { poolId: pool.poolId, key: item.key });
        }
      }
      for (const pool of changed) save(pool);
      return ours;
    });
    for (const pool of active) {
      let started = false;
      for (const item of pool.tasks) {
        const attempt = item.attempt;
        if (!attempt) continue;
        const stopping = pool.state === 'stopping' || Boolean(attempt.resolution);
        if (!live.has(attempt.fence) && (enabled || attempt.admitted || stopping)) {
          run(pool, item, attempt);
          started = true;
        }
        if (stopping) {
          later();
          const unanswered = attempt.placed && !attempt.admitted && !attempt.report && !attempt.delivered;
          if (pool.state === 'stopping' ? !attempt.sessionId || unanswered : !attempt.sessionId && !attempt.placed) {
            live.get(attempt.fence)?.abort();
          } else if (attempt.sessionId) void agents.interrupt(attempt.placed?.directory ?? pool.directory, attempt.sessionId);
        }
      }
      if (started) options.changed(pool.owner, projection(pool));
      if (enabled) access.flush(pool);
      for (const note of pool.outbox) void deliver(pool, note);
    }
    return unprepared.size > 0;
  }

  function prepare() {
    if (preparing) return;
    preparing = true;
    void prepareAreas(store, areaMaps, elsewhere).finally(() => { preparing = false; }).then(pass, (error) => {
      console.warn('[squad] Could not read area maps:', reason(error));
      later();
    });
  }

  function wake() { pass(new Map()); }

  function pass(maps: ReadonlyMap<string, AttachedMaps>) {
    if (closed || !store.exists()) return;
    void options.enabled().then((enabled) => {
      if (schedule(enabled, maps)) prepare();
    }).catch(error => {
      console.warn('[squad] Could not schedule:', reason(error));
      later();
    });
  }

  function checkLinks(pool: Pool) {
    const sources = new Map([[pool.poolId, pool]]);
    for (const task of pool.tasks) {
      const { followUp } = task;
      if (!followUp || task.linkedFinding) continue;
      const id = storedId(followUp.squadId);
      const source = sources.get(id) ?? store.get(id);
      if (!source || source.owner !== pool.owner) throw new Error('Link a finding from a squad owned by this session');
      sources.set(id, source);
      const record = source.tasks.find(t => t.key === followUp.key)?.history?.find(h => h.attempt === followUp.attempt);
      const finding = record?.report?.findings?.find(f => f.id === followUp.findingId);
      if (!finding) throw new Error('Unknown finding in the specified attempt');
      task.linkedFinding = finding;
      followUp.squadId = shownId(id);
    }
  }

  function receiveReport(session: string, id: string, input: ReturnType<typeof readWorkerReport>, remote?: Remote, poolFence?: string, poolReportId?: string, submission: Submission = { undo: () => {} }) {
    const { artifacts, help, map, land, ...body } = input;
    const fence = remote?.fence ?? z.string().min(1).parse(poolFence);
    const reportId = z.string().min(1).max(512).optional().parse(remote?.reportId ?? poolReportId);
    let duplicate = false;
    let item = '';
    let learned: { directory: string; areas: string[]; source: string } | undefined;
    const accepted = update(id, pool => {
      const task = pool.tasks.find(t => t.state === 'running' && t.attempt?.fence === fence);
      const attempt = task?.attempt;
      if (!task || !attempt || (attempt.sessionId !== session && (!remote || attempt.sessionId)) || (pool.state !== 'running' && pool.state !== 'paused')
        || (remote ? attempt.placed?.nodeId !== remote.nodeId || task.key !== remote.key : attempt.placed)) return false;
      if (reportId && attempt.reportIds?.includes(reportId)) {
        duplicate = true;
        return false;
      }
      if (attempt.report) throw new OpenChamberControlError('Your final report for this attempt is already accepted. Nothing more to send, end your turn.', 409);
      if (attempt.delivered || attempt.resolution) return false;
      if (map) assertArea(task.area ?? [], map);
      if (land !== undefined) landings.attach(task, submission);
      attempt.sessionId = session;
      item = `${shownId(id)}/${task.key}`;
      learned = { directory: pool.directory, areas: task.area ?? [], source: item };
      if (reportId) (attempt.reportIds ??= []).push(reportId);
      const report: Report = { ...body, knowledge: body.knowledge ?? [], tasks: body.tasks ?? [] };
      if (help) {
        attempt.requestedHelp = true;
        report.question = `Help requested for attempt ${task.attempts}: ${help.task}\nWhy: ${help.reason}`;
      }
      if (artifacts?.length) {
        const captured = remote ? capturedArtifacts.parse(remote.captured) : captureArtifacts(fence, artifacts);
        report.artifacts = store.saveArtifacts(id, task.key, artifacts, captured);
      }
      validateReport(task, report);
      recordReport(attempt, report);
      pool.outbox = pool.outbox.filter(note => note.kind !== 'stall' || note.key !== task.key);
      if (report.state === 'progress' || report.state === 'waiting') {
        (attempt.updates ??= []).push(report);
        if (Buffer.byteLength(JSON.stringify(attempt.updates)) > MAX_UPDATE_BYTES) {
          throw new OpenChamberControlError('Interim reports exceed 256 KiB for this attempt. Keep the final report separate.', 413);
        }
      } else {
        if (report.tasks.length) {
          if (report.tasks.some(t => t.followUp && storedId(t.followUp.squadId) !== id)) {
            throw new Error('Only the owner can link findings from another squad');
          }
          enqueue(structuredClone(pool), report.tasks, task.key);
        }
        attempt.report = report;
      }
      return true;
    });
    if (duplicate) return { accepted: true };
    if (!accepted) throw new OpenChamberControlError('Only the active worker may report for this attempt', 403);
    if (land === undefined && !help && !input.question && ['done', 'failed'].includes(input.state ?? 'done')) landings.withoutLand(item);
    supervision.reported(fence);
    if (!remote && artifacts?.length) discardStagedArtifacts(fence, artifacts);
    if (map && learned) {
      void areaMaps.learn(learned.directory, learned.areas, map, learned.source).then((refused) => {
        if (refused) console.warn(`[squad] ${refused}`);
      }).catch((error) => console.warn('[squad] Could not save map corrections:', reason(error)));
      if (!map.area && !learned.areas.length) return { accepted: true, note: 'map was not saved: this task had no area map.' };
    }
    return { accepted: true, ...(submission.land && { land: landingNote(submission.land) }) };
  }

  async function takeReport(session: string, id: string, raw: JsonValue, fence?: string, reportId?: string) {
    const input = readWorkerReport(raw);
    const mark = Symbol(fence);
    submitting.set(mark, fence);
    try {
      const submission = await landings.submit(session, id, input, fence, reportId);
      try {
        return receiveReport(session, id, input, undefined, fence, reportId, submission);
      } catch (error) {
        submission.undo();
        throw error;
      }
    } finally {
      submitting.delete(mark);
    }
  }

  function workerAction(session: string, id: string, action: string, raw: JsonValue, remote?: Remote, poolFence?: string, poolReportId?: string) {
    return action === 'report.send' ? receiveReport(session, id, readWorkerReport(raw), remote, poolFence, poolReportId) : access.workerAction(session, id, action, raw, remote, poolFence);
  }

  async function executeAction(action: string, input: { squad?: unknown; squadId?: unknown; poolFence?: unknown; poolReportId?: unknown }, owner?: string | null) {
    if (!owner || !await options.enabled()) throw new OpenChamberControlError('A squad needs an enabled control tool and a calling session', 403);
    const id = () => storedId(z.string().min(1).parse(input.squadId));
    const checkAreas = async (directory: string | undefined) => {
      if (directory) await areaMaps.assertKnown(directory, areasNamed(z.json().optional().parse(input.squad)));
    };
    if (['squad.knowledge', 'squad.message', 'squad.messages', 'squad.status', 'squad.result', 'report.send'].includes(action)) {
      if (action === 'report.send') {
        await checkAreas(store.get(id())?.directory);
        return takeReport(owner, id(), z.json().parse(input.squad ?? {}), z.string().optional().parse(input.poolFence), z.string().optional().parse(input.poolReportId));
      }
      return workerAction(owner, id(), action, z.json().parse(input.squad ?? {}), undefined,
        z.string().optional().parse(input.poolFence), z.string().optional().parse(input.poolReportId));
    }
    if (input.poolFence !== undefined) throw new OpenChamberControlError('Only the owner can manage this squad', 403);
    if (action === 'squad.list') return list(owner).map(shown);
    const directory = await options.ownerDirectory(owner);
    const owned = () => {
      const pool = store.get(id());
      if (!pool || pool.owner !== owner) throw new OpenChamberControlError('Squad not found for this owner', 404);
      return pool;
    };
    await checkAreas(action === 'squad.create' ? directory : owned().directory);
    const result = store.transaction(save => {
      if (action === 'squad.create') {
        const pool = create(owner, directory, parseSquadInput(action, createInput, input.squad));
        checkLinks(pool);
        save(pool);
        return projection(pool);
      }
      const pool = owned();
      if (elsewhere(pool)) throw new Error('Another running server owns this squad');
      mutate(pool, action, z.json().optional().parse(input.squad));
      checkLinks(pool);
      save(pool);
      return projection(pool);
    });
    options.changed(owner, result);
    wake();
    return shown(result);
  }

  async function receiveAgentTurn(turn: DeliveredTurn) {
    const accepted = update(turn.runId, pool => {
      const attempt = pool.tasks.find(t => t.key === turn.agentKey)?.attempt;
      if (!attempt || attempt.placed?.nodeId !== turn.nodeId || attempt.fence !== turn.requestId) return false;
      if (attempt.delivered || (attempt.sessionId && turn.turn !== agentTurnKey(attempt.sessionId, attempt.afterIdleId ?? null))) return false;
      attempt.delivered = { turn: turn.turn, outcome: turn.outcome, usage: turn.usage?.usage ?? null };
      return true;
    });
    if (accepted) agents.takeTurn?.(turn.nodeId, turn.turn);
    return accepted;
  }

  function shutdown() {
    closed = true;
    rotatedNotes.clear();
    access.shutdown();
    clearTimeout(retry);
    for (const controller of live.values()) controller.abort(WORKFLOW_PARKED);
    if (store.exists()) store.transaction(save => {
      for (const pool of store.active()) if (pool.pid === process.pid) {
        supervision.checkpoint(pool);
        delete pool.pid;
        save(pool);
      }
    });
    supervision.shutdown();
    areaMaps.close();
    store.close();
  }
  const nodes = () => store.plans().flatMap(p => p.workers.flatMap(worker => worker.machine?.nodeId ?? []));
  const executing = (poolId: string) => store.plans(poolId).flatMap(p => p.workers.flatMap(worker =>
    live.has(worker.fence) ? [{ sessionId: worker.sessionId, machine: worker.machine }] : []));
  return { list, openStatuses, squads, executeAction, receiveAgentTurn, wake, shutdown, nodes, workerAction, executing, landings, budgets, details: store.details };
}
