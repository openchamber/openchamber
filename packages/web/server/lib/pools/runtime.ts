import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { WORKFLOW_PARKED } from '../workflows/agent-session.js';
import type { DeliveredTurn, SyntheticMessage, WorkflowAgentSessions } from '../workflows/contracts.js';
import { agentTurnKey, createWorkflowAgentRouter, type MachineAgentPort } from '../workflows/machine-agents.js';
import { createInput, knowledgeInput, type Attempt, type Item, type Pool, type Usage } from './contracts.js';
import { claim, create, heldResources, mutate, projection, remember, settle } from './queue.js';
import { shown, shownNote, storedId } from './names.js';
import { poolStatus, type UsageOf } from './status.js';
import { createPoolStore, type PoolPlan } from './store.js';

interface Options {
  dataDir: string;
  local: WorkflowAgentSessions;
  machines: () => MachineAgentPort | null;
  postSynthetic: (session: string, body: SyntheticMessage) => Promise<void>;
  enabled: () => Promise<boolean>;
  changed: (owner: string, pool: ReturnType<typeof projection>) => void;
  ownerDirectory: (session: string) => Promise<string>;
  usageOf?: UsageOf | undefined;
}

const USAGE_TIMEOUT_MS = 15_000;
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
  const agents = createWorkflowAgentRouter(options);
  const live = new Map<string, AbortController>();
  const delivering = new Set<string>();
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const list = store.owned;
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
      save(pool);
      return { id: pool.owner, summary: projection(pool) };
    });
    if (owner) options.changed(owner.id, owner.summary);
    return Boolean(owner);
  }

  async function deliver(pool: Pool, note: Pool['outbox'][number]) {
    if (delivering.has(note.id)) return;
    delivering.add(note.id);
    try {
      try {
        await options.postSynthetic(pool.owner, {
          id: note.id, description: 'Squad', text: shownNote(note.text), delivery: 'steer', resume: true,
          metadata: { source: 'openchamber-pool', poolId: pool.poolId, kind: note.kind },
        });
      } catch (error) {
        if (!z.object({ status: z.union([z.literal(409), z.literal(404)]) }).safeParse(error).success) throw error;
      }
      update(pool.poolId, current => {
        current.outbox = current.outbox.filter(n => n.id !== note.id);
        return true;
      });
    } catch {
      later();
    } finally {
      delivering.delete(note.id);
    }
  }

  function run(pool: Pool, item: Item, attempt: Attempt) {
    const { fence, profile, prompt } = attempt;
    const { poolId, owner, directory } = pool;
    const controller = new AbortController();
    const { signal } = controller;
    live.set(fence, controller);
    const current = (state: Pool) => state.tasks.find(t => t.attempt?.fence === fence);
    const checkpoint = (patch: Partial<Attempt>) => {
      if (!update(poolId, state => {
        const task = current(state);
        if (!task?.attempt) return false;
        Object.assign(task.attempt, patch);
        return true;
      })) throw new Error('Claim no longer active');
      Object.assign(attempt, patch);
    };
    const complete = (text: string, error?: string) => update(poolId, state => {
      const task = current(state);
      if (!task) return false;
      const delivered = task.attempt?.delivered;
      settle(state, task, text, error, delivered ? delivered.usage : usage);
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
      if (pool.state === 'stopping' && !attempt.sessionId && !attempt.placed) throw new Error('Stopped before dispatch');
      const common = {
        runId: poolId, agentKey: item.key, requestId: fence, signal,
        readDelivered(sessionId: string, idle: string | null) {
          const state = store.get(poolId);
          const delivered = state && current(state)?.attempt?.delivered;
          return delivered?.turn === agentTurnKey(sessionId, idle) ? delivered.outcome : undefined;
        },
      };
      const admission = { id: `msg_${fence.replaceAll('-', '')}`, afterIdleId: null, beforePrompt: async () => {} };
      const onPrompt = () => checkpoint({ admitted: true });
      if (attempt.sessionId && (attempt.admitted || !attempt.placed)) {
        const request = { ...common, directory: attempt.placed?.directory ?? directory, sessionId: attempt.sessionId };
        if (await agents.sessionGone(request)) throw new Error('Worker session was deleted');
        if (attempt.admitted) return agents.attach({ ...request, afterIdleId: null });
        return agents.followUp({ ...request, admission, onPrompt, text: prompt });
      }
      const started = await agents.start({
        ...common, directory, parentSessionId: owner, title: `Squad: ${item.key}`, agent: 'build',
        model: profile.model, target: profile.target, placement: attempt.placed, text: prompt, admission,
        onPlaced: async placed => checkpoint({ placed }),
        onSession: sessionId => checkpoint({ sessionId }), onPrompt,
      });
      return started.outcome;
    };
    const settled = execute().finally(() => closed ? undefined : readSpend().catch(() => undefined));
    void settled.then(result => {
      if (closed) return;
      complete(result.text, result.state === 'completed' ? undefined : result.errorMessage || result.state);
    }).catch(error => {
      if (!closed) complete('', reason(error) || 'Worker failed');
    }).catch(() => later()).finally(() => {
      live.delete(fence);
      if (!closed) wake();
    });
  }

  const status = (pool: Pool, plans: PoolPlan[]) => poolStatus(pool, plans, options.usageOf ?? (() => null), Date.now());
  function openStatuses(owner: string) {
    const open = list(owner).filter(({ state }) => state !== 'done' && state !== 'stopped');
    const plans = open.length ? store.plans() : [];
    return open.flatMap(({ poolId }) => {
      const pool = store.get(poolId);
      return pool ? [status(pool, plans)] : [];
    });
  }

  function schedule(enabled: boolean) {
    if (closed) return;
    const active = store.transaction(save => {
      const plans = store.plans();
      const held = heldResources(plans);
      const ours: Pool[] = [];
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
        let changed = pool.pid !== process.pid;
        pool.pid = process.pid;
        const recent = () => store.latest(pool.poolId);
        for (let item = enabled && claim(pool, held, recent); item; item = claim(pool, held, recent)) {
          changed = true;
          for (const id of item.resources) held.set(id, { poolId: pool.poolId, key: item.key });
        }
        if (changed) save(pool);
      }
      return ours;
    });
    for (const pool of active) {
      let started = false;
      for (const item of pool.tasks) {
        const attempt = item.attempt;
        if (!attempt) continue;
        if (!live.has(attempt.fence) && (enabled || attempt.admitted || pool.state === 'stopping')) {
          run(pool, item, attempt);
          started = true;
        }
        if (pool.state === 'stopping') {
          if (attempt.sessionId) void agents.interrupt(attempt.placed?.directory ?? pool.directory, attempt.sessionId);
          else live.get(attempt.fence)?.abort();
        }
      }
      if (started) options.changed(pool.owner, projection(pool));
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

  function knowledge(session: string, id: string, input: z.infer<typeof knowledgeInput>, remote?: { nodeId: string; key: string; fence: string }) {
    return store.transaction(save => {
      const pool = store.get(id);
      const task = pool?.tasks.find(t => t.state === 'running' && t.attempt && !t.attempt.delivered &&
        t.attempt.sessionId === session && (remote
          ? t.attempt.placed?.nodeId === remote.nodeId && t.key === remote.key && t.attempt.fence === remote.fence
          : !t.attempt.placed));
      const owner = !remote && pool?.owner === session;
      const open = pool?.state === 'running' || pool?.state === 'paused';
      if (!pool || (!owner && (!task || !open))) throw new OpenChamberControlError('Squad knowledge requires the owner or a current claim', 403);
      if (input.knowledge.length) {
        if (!open) throw new Error('This squad is closing or finished');
        remember(pool, input.knowledge, task);
        save(pool);
      }
      return store.page(pool.poolId, input);
    });
  }

  async function executeAction(action: string, input: { squad?: unknown; squadId?: unknown }, owner?: string | null) {
    if (!owner || !await options.enabled()) throw new OpenChamberControlError('A squad needs an enabled control tool and a calling session', 403);
    if (action === 'squad.list') return list(owner).map(shown);
    const id = () => storedId(z.string().min(1).parse(input.squadId));
    if (action === 'squad.knowledge') return knowledge(owner, id(), knowledgeInput.parse(input.squad ?? {}));
    const directory = await options.ownerDirectory(owner);
    const owned = () => {
      const pool = store.get(id());
      if (!pool || pool.owner !== owner) throw new OpenChamberControlError('Squad not found for this owner', 404);
      return pool;
    };
    if (action === 'squad.status' || action === 'squad.result') return store.transaction(() => {
      const pool = owned();
      return { ...status(pool, store.plans()),
        roles: pool.roles, approvedModels: pool.approvedModels, knowledge: store.latest(pool.poolId) };
    });
    const result = store.transaction(save => {
      if (action === 'squad.create') {
        const pool = create(owner, directory, createInput.parse(input.squad));
        save(pool);
        return projection(pool);
      }
      const pool = owned();
      if (elsewhere(pool)) throw new Error('Another running server owns this squad');
      mutate(pool, action, z.json().optional().parse(input.squad));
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
      if (attempt.sessionId && turn.turn !== agentTurnKey(attempt.sessionId, null)) return false;
      attempt.delivered = { turn: turn.turn, outcome: turn.outcome, usage: turn.usage?.usage ?? null };
      return true;
    });
    if (accepted) agents.takeTurn?.(turn.nodeId, turn.turn);
    return accepted;
  }

  function shutdown() {
    closed = true;
    clearTimeout(retry);
    for (const controller of live.values()) controller.abort(WORKFLOW_PARKED);
    if (store.exists()) store.transaction(save => {
      for (const pool of store.active()) if (pool.pid === process.pid) {
        delete pool.pid;
        save(pool);
      }
    });
    store.close();
  }
  const nodes = () => store.plans().flatMap(p => p.workers.flatMap(worker => worker.machine?.nodeId ?? []));
  const executing = (poolId: string) => store.plans(poolId).flatMap(p => p.workers.flatMap(worker =>
    live.has(worker.fence) ? [{ sessionId: worker.sessionId, machine: worker.machine }] : []));
  return { list, openStatuses, executeAction, receiveAgentTurn, wake, shutdown, nodes, knowledge, executing, details: store.details };
}
