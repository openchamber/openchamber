import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { WORKFLOW_PARKED } from '../workflows/agent-session.js';
import type { DeliveredTurn, SyntheticMessage, WorkflowAgentSessions } from '../workflows/contracts.js';
import { agentTurnKey, createWorkflowAgentRouter, type MachineAgentPort } from '../workflows/machine-agents.js';
import { createInput, knowledgeInput, type Attempt, type Item, type Pool } from './contracts.js';
import { claim, create, mutate, projection, remember, settle } from './queue.js';
import { createPoolStore } from './store.js';

interface Options {
  dataDir: string;
  local: WorkflowAgentSessions;
  machines: () => MachineAgentPort | null;
  postSynthetic: (session: string, body: SyntheticMessage) => Promise<void>;
  enabled: () => Promise<boolean>;
  changed: (owner: string, pool: ReturnType<typeof projection>) => void;
  ownerDirectory: (session: string) => Promise<string>;
}

const reason = (cause: unknown) => cause instanceof Error ? cause.message : 'Pool operation failed';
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
          id: note.id, description: 'Pool', text: note.text, delivery: 'steer', resume: true,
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
      settle(state, task, text, error);
      return true;
    });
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
        ...common, directory, parentSessionId: owner, title: `Pool: ${item.key}`, agent: 'build',
        model: profile.model, target: profile.target, placement: attempt.placed, text: prompt, admission,
        onPlaced: async placed => checkpoint({ placed }),
        onSession: sessionId => checkpoint({ sessionId }), onPrompt,
      });
      return started.outcome;
    };
    void execute().then(result => {
      if (closed) return;
      complete(result.text, result.state === 'completed' ? undefined : result.errorMessage || result.state);
    }).catch(error => {
      if (!closed) complete('', reason(error) || 'Worker failed');
    }).catch(() => later()).finally(() => {
      live.delete(fence);
      if (!closed) wake();
    });
  }

  function schedule(enabled: boolean) {
    if (closed) return;
    const active = store.transaction(save => {
      const plans = store.plans();
      const held = new Set(plans.flatMap(p => p.workers.flatMap(worker => worker.resources)));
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
          for (const id of item.resources) held.add(id);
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
      console.warn('[pool] Could not schedule:', reason(error));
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
      if (!pool || (!owner && (!task || !open))) throw new OpenChamberControlError('Pool knowledge requires the owner or a current claim', 403);
      if (input.knowledge.length) {
        if (!open) throw new Error('This pool is closing or finished');
        remember(pool, input.knowledge, task);
        save(pool);
      }
      return store.page(pool.poolId, input);
    });
  }

  async function executeAction(action: string, input: { pool?: unknown; poolId?: unknown }, owner?: string | null) {
    if (!owner || !await options.enabled()) throw new OpenChamberControlError('Pool needs an enabled control tool and a calling session', 403);
    if (action === 'pool.list') return list(owner);
    if (action === 'pool.knowledge') return knowledge(owner, z.string().min(1).parse(input.poolId), knowledgeInput.parse(input.pool ?? {}));
    const directory = await options.ownerDirectory(owner);
    const result = store.transaction(save => {
      if (action === 'pool.create') {
        const pool = create(owner, directory, createInput.parse(input.pool));
        save(pool);
        return projection(pool);
      }
      const pool = store.get(z.string().min(1).parse(input.poolId));
      if (!pool || pool.owner !== owner) throw new OpenChamberControlError('Pool not found for this owner', 404);
      if (action === 'pool.status' || action === 'pool.result') {
        return { ...projection(pool), roles: pool.roles, limit: pool.limit, approvedModels: pool.approvedModels,
          tasks: pool.tasks.map(({ attempt, machine, ...task }) => ({ ...task, sessionId: attempt ? attempt.sessionId : task.sessionId,
            model: attempt?.profile.model ?? task.model, machine: attempt ? attempt.placed?.name : machine?.name })),
          knowledge: store.latest(pool.poolId) };
      }
      if (elsewhere(pool)) throw new Error('Another running server owns this pool');
      mutate(pool, action, z.json().optional().parse(input.pool));
      save(pool);
      return projection(pool);
    });
    if (!['pool.status', 'pool.result'].includes(action)) {
      options.changed(owner, result);
      wake();
    }
    return result;
  }

  async function receiveAgentTurn(turn: DeliveredTurn) {
    const accepted = update(turn.runId, pool => {
      const attempt = pool.tasks.find(t => t.key === turn.agentKey)?.attempt;
      if (!attempt || attempt.placed?.nodeId !== turn.nodeId || attempt.fence !== turn.requestId) return false;
      if (attempt.sessionId && turn.turn !== agentTurnKey(attempt.sessionId, null)) return false;
      attempt.delivered = { turn: turn.turn, outcome: turn.outcome };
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
  return { list, executeAction, receiveAgentTurn, wake, shutdown, nodes, knowledge, executing, details: store.details };
}
