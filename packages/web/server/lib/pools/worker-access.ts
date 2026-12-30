import { createHash } from 'node:crypto';
import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { SyntheticMessage } from '../workflows/contracts.js';
import type { MachineAgentPort } from '../workflows/machine-agents.js';
import type { JsonValue } from '../shared/json-values.js';
import { knowledgeInput, messageInput, type Pool } from './contracts.js';
import { parseSquadInput } from './input.js';
import { noticeBody } from './mailbox.js';
import { messagePage, pageInput, sendMessage } from './messaging.js';
import { mutate, projection, remember } from './queue.js';
import { coordinatorTask } from './coordinator.js';
import { resultInput, taskResults } from './results.js';
import type { poolStatus } from './status.js';
import type { createPoolStore, PoolPlan } from './store.js';
import { composeResult, manualBatches, unitStatus } from './unit-result.js';

interface Options {
  store: ReturnType<typeof createPoolStore>;
  wake: () => void;
  status: (pool: Pool, plans: PoolPlan[]) => ReturnType<typeof poolStatus>;
  changed: (owner: string, summary: ReturnType<typeof projection>) => void;
  postSynthetic: (session: string, body: SyntheticMessage) => Promise<void>;
  machines: () => MachineAgentPort | null;
  enabled: () => Promise<boolean>;
}

export function createWorkerAccess({ store, wake, status, changed, postSynthetic, machines, enabled }: Options) {
  let stopped = false;
  const pending = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function workerAction(session: string, id: string, action: string, raw: JsonValue,
    remote?: { nodeId: string; key: string; fence: string }, poolFence?: string) {
    let update: { owner: string; summary: ReturnType<typeof projection> } | undefined;
    const result = store.transaction(save => {
      const pool = store.get(id);
      const task = pool?.tasks.find(t => t.state === 'running' && t.attempt && !t.attempt.delivered && !t.attempt.report &&
        t.attempt.sessionId === session && (remote
          ? t.attempt.placed?.nodeId === remote.nodeId && t.key === remote.key && t.attempt.fence === remote.fence
          : !t.attempt.placed && (poolFence === t.attempt.fence ||
            (action === 'squad.knowledge' && poolFence === undefined && !t.attempt.reportRequired && !t.attempt.afterIdleId))));
      const owner = !remote && pool?.owner === session;
      const open = pool?.state === 'running' || pool?.state === 'paused';
      if (!remote && !owner && pool?.tasks.some(t => t.attempt?.report && t.attempt.sessionId === session && t.attempt.fence === poolFence)) {
        throw new OpenChamberControlError('Your final report for this attempt is already accepted, so this claim has ended. End your turn.', 403);
      }
      if (!pool || (!owner && (!task || !open))) throw new OpenChamberControlError('Squad not found. Access requires the owner or a current claim', 403);
      if (action === 'squad.status' || action === 'squad.result') {
        const overview = status(pool, store.plans());
        const result = pool.result ?? composeResult(pool);
        const assignment = z.strictObject({ batch: z.number().int().positive() }).safeParse(raw).data;
        if ((owner || (task && task === coordinatorTask(pool))) && action === 'squad.result' && assignment) {
          const { batch } = assignment;
          const request = (pool.requests ?? pool.batches ?? manualBatches(pool)).find(r => r.batch === batch);
          if (!request) throw new OpenChamberControlError('No such squad assignment', 404);
          return { squadId: overview.squadId, title: pool.title, batch, outcome: request.outcome, authority: request.authority, result: request.result ?? null };
        }
        const unit = z.strictObject({ view: z.literal('unit') }).safeParse(raw).success;
        if (owner && unit) {
          const summary = unitStatus(pool, overview);
          return action === 'squad.status' ? summary : { ...summary, result: result ?? null };
        }
        const query = action === 'squad.result' ? parseSquadInput(action, resultInput, unit ? {} : raw) : undefined;
        const view = query ? { ...overview, ...taskResults(pool, overview.tasks, query) } : overview;
        if (owner) {
          if (query && Object.keys(query).length && !query.all) return view;
          return { ...view, result, roles: action === 'squad.status' ? pool.roles.map(({ name, worker, model, limit }) => ({ name, worker, model, limit })) : pool.roles,
            approvedModels: pool.approvedModels, knowledge: store.latest(id) };
        }
        return { ...view, tasks: view.tasks.map(t => ({ ...t, reasons: undefined, why: undefined, waitingFor: t.waitingFor?.map(blocker =>
          blocker.reason === 'resource' && blocker.squadId !== view.squadId ? { reason: blocker.reason, name: blocker.name } : blocker) })) };
      }
      if (action === 'squad.messages') return messagePage(pool, parseSquadInput(action, pageInput, raw));
      const commit = () => {
        if (!open) throw new Error('This squad is closing or finished');
        save(pool);
        update = { owner: pool.owner, summary: projection(pool) };
      };
      if (action === 'squad.message') {
        const instruction = owner && messageInput.pick({ text: true }).safeParse(raw).data;
        if (instruction) {
          const manager = coordinatorTask(pool);
          if (manager) {
            if (manager.state === 'blocked') {
              mutate(pool, 'squad.answer', { key: manager.key, answer: instruction.text });
              delete manager.answer;
            }
            sendMessage(pool, { to: { task: manager.key }, text: instruction.text });
            pool.changedInstructions = true;
          } else {
            (pool.instructions ??= []).push(instruction.text);
            const active = pool.tasks.filter(t => t.attempt && !t.attempt.report).map(t => t.key);
            if (active.length) sendMessage(pool, { to: { tasks: active }, text: instruction.text });
          }
          commit();
          return { recorded: true };
        }
        const count = pool.messages.length;
        const message = sendMessage(pool, parseSquadInput(action, messageInput, raw), task);
        if (count !== pool.messages.length) commit();
        return message;
      }
      if (action !== 'squad.knowledge') throw new OpenChamberControlError('Only the owner can manage this squad', 403);
      const input = parseSquadInput(action, knowledgeInput, raw);
      if (input.knowledge.length) {
        remember(pool, input.knowledge, task);
        commit();
      }
      return store.page(id, input);
    });
    if (update) {
      changed(update.owner, update.summary);
      wake();
    }
    return result;
  }

  async function deliver(poolId: string, fence: string, kind: 'knowledge' | 'message') {
    if (!await enabled() || stopped) return;
    const pool = store.get(poolId);
    if (!pool || (pool.state !== 'running' && pool.state !== 'paused')) return;
    const task = pool.tasks.find(t => t.attempt?.fence === fence);
    const attempt = task?.attempt;
    if (!task || !attempt?.admitted || !attempt.sessionId || attempt.delivered || attempt.report) return;
    const { sessionId, placed } = attempt;
    const after = attempt.knowledgeAfter ?? 0;
    const message = pool.messages.find(m => m.pending.includes(task.key));
    if (kind === 'message' && !message) return;
    const page = kind === 'knowledge' ? store.page(poolId, { query: '', knowledge: [], after, limit: 32 }) : undefined;
    if (page && page.after === after) return;
    const facts = page?.facts.filter(fact => fact.source !== task.key || fact.attempt !== task.attempts);
    if (!page || facts?.length) {
      const text = page
        ? `New squad facts since ${after}. Read full entries with squad.knowledge after:${after} if needed. ${JSON.stringify(facts?.map(f => ({ id: f.id, source: f.source, text: f.text.slice(0, 240) })))}`
        : `${task === coordinatorTask(pool) ? 'Latest squad message' : 'Squad message'} #${message?.id} from ${message?.from}. Reply only if needed. ${message?.text}`;
      const id = `msg_${createHash('sha256').update(`${fence}:${kind}:${page?.after ?? message?.id}`).digest('hex').slice(0, 40)}`;
      const input = { directory: placed ? parseNodeKey(placed.directory)?.path ?? placed.directory : pool.directory,
        runId: poolId, sessionId, fence, agentKey: task.key, id, kind, text };
      if (placed) {
        const port = machines();
        if (!port) throw new Error('The worker machine is offline');
        await port.call(placed.nodeId, { action: 'workflow-agent.pool-notice', input });
      } else {
        const outcome = await sendSyntheticWithConflictRecovery(id, {
          isCurrent: () => !stopped && Boolean(store.get(poolId)?.tasks.some(t => t.attempt?.fence === fence && !t.attempt.delivered && !t.attempt.report)),
          send: (messageId) => postSynthetic(sessionId, noticeBody({ ...input, id: messageId })),
          onConflict: (event) => console.warn(formatSyntheticConflictWarning('pools-worker', { sessionID: sessionId, entityId: poolId }, event)),
        });
        if (outcome === 'aborted') return;
      }
    }
    if (stopped) return;
    store.transaction(save => {
      const current = store.get(poolId);
      const claim = current?.tasks.find(t => t.attempt?.fence === fence)?.attempt;
      if (!current || !claim) return;
      if (page) claim.knowledgeAfter = page.after;
      else {
        const sent = current.messages.find(m => m.id === message?.id);
        if (!sent) return;
        sent.pending = sent.pending.filter(key => key !== task.key);
      }
      save(current);
    });
    return true;
  }

  function schedule(poolId: string, fence: string, kind: 'knowledge' | 'message', delay: number) {
    const key = `${fence}:${kind}`;
    if (stopped || pending.has(key) || timers.has(key)) return;
    const run = () => {
      timers.delete(key);
      pending.add(key);
      void deliver(poolId, fence, kind).then(delivered => {
        pending.delete(key);
        if (delivered && !stopped) wake();
      }, () => {
        pending.delete(key);
        schedule(poolId, fence, kind, 10000);
      });
    };
    if (!delay) return run();
    const timer = setTimeout(run, delay);
    timer.unref?.();
    timers.set(key, timer);
  }

  function flush(pool: Pool) {
    if (pool.state !== 'running' && pool.state !== 'paused') return;
    for (const { key, attempt } of pool.tasks) {
      if (!attempt?.admitted || attempt.delivered || attempt.report) continue;
      if (pool.messages.some(m => m.pending.includes(key))) schedule(pool.poolId, attempt.fence, 'message', 0);
      if ((attempt.knowledgeAfter ?? 0) < (pool.knowledgeNewest ?? 0)) schedule(pool.poolId, attempt.fence, 'knowledge', 2000);
    }
  }

  function shutdown() {
    stopped = true;
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  }
  return { workerAction, flush, shutdown };
}
