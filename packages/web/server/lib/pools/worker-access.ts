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
import { markRouted, messagePage, pageInput, PeerCheck, peerMessage, peerPrompt, publicMessage, routeToLead, sendMessage, updateQuestion, updateReceipt } from './messaging.js';
import { projection, remember } from './queue.js';
import { coordinatorTask } from './coordinator.js';
import { shownId, storedId } from './names.js';
import { resultInput, taskResults } from './results.js';
import type { poolStatus } from './status.js';
import type { createPoolStore, PoolPlan } from './store.js';
import { composeResult, manualBatches, unitStatus } from './unit-result.js';
import { memberResult } from './member-wait.js';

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

  async function supportsPeers(node: string) {
    const port = machines();
    if (!port?.requireCoordinator) throw new Error(`Cannot check Squad coordinator support on ${node}. Update OpenChamber and reconnect.`);
    try {
      await port.requireCoordinator(node);
      return true;
    } catch (error) {
      if (error instanceof OpenChamberControlError && error.code === 'squad_update_required') return false;
      throw error;
    }
  }

  function workerAction(session: string, id: string, action: string, raw: JsonValue,
    remote?: { nodeId: string; key: string; fence: string }, poolFence?: string) {
    const updates: { owner: string; summary: ReturnType<typeof projection> }[] = [];
    const checked = new Map<string, boolean>();
    const apply = () => store.transaction(save => {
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
        const peers = action === 'squad.status' ? { peerMessages: pool.messages.filter(m => m.peer).map(publicMessage) } : {};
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
          return action === 'squad.status' ? { ...summary, ...peers } : { ...summary, result: result ?? null };
        }
        const query = action === 'squad.result' ? parseSquadInput(action, resultInput, unit ? {} : raw) : undefined;
        const view = query ? { ...overview, ...taskResults(pool, overview.tasks, query) } : { ...overview, ...peers };
        if (owner) {
          if (query && Object.keys(query).length && !query.all) return view;
          return { ...view, result, roles: action === 'squad.status' ? pool.roles.map(({ name, worker, model, limit }) => ({ name, worker, model, limit })) : pool.roles,
            approvedModels: pool.approvedModels, knowledge: store.latest(id) };
        }
        return { ...view, tasks: view.tasks.map(t => ({ ...t, reasons: undefined, why: undefined, waitingFor: t.waitingFor?.map(blocker =>
          blocker.reason === 'resource' && blocker.squadId !== view.squadId ? { reason: blocker.reason, name: blocker.name } : blocker) })) };
      }
      if (action === 'squad.messages') return messagePage(pool, parseSquadInput(action, pageInput, raw));
      const commit = (subject = pool) => {
        if (!open) throw new Error('This squad is closing or finished');
        save(subject);
        updates.push({ owner: subject.owner, summary: projection(subject) });
      };
      if (action === 'squad.message') {
        const peer = messageInput.pick({ text: true }).extend({ peer: z.string().min(1) }).safeParse(raw).data;
        if (peer) return peerMessage(store, pool, task, peer.peer, peer.text, commit, checked);
        const instruction = owner && messageInput.pick({ text: true }).safeParse(raw).data;
        if (instruction) {
          const manager = coordinatorTask(pool);
          if (manager) {
            if (manager.state === 'blocked') {
              manager.state = 'queued';
              manager.queuedAt = Date.now();
            }
            sendMessage(pool, { to: { task: manager.key }, text: instruction.text });
          } else {
            (pool.instructions ??= []).push(instruction.text);
            const active = pool.tasks.filter(t => t.attempt && !t.attempt.report).map(t => t.key);
            if (active.length) sendMessage(pool, { to: { tasks: active }, text: instruction.text });
          }
          commit();
          return { recorded: true };
        }
        const count = pool.messages.length;
        const input = parseSquadInput(action, messageInput, raw);
        const { to } = input;
        const keys = 'task' in to ? [to.task] : 'tasks' in to ? to.tasks : [];
        for (const key of keys) {
          const target = pool.tasks.find(t => t.key === key);
          if (!target || target === coordinatorTask(pool)) continue;
          const report = target.attempt?.report;
          if (target.state === 'done' || target.state === 'cancelled' || (report?.state === 'done' && report.outcome !== 'ready')) {
            const outcome = report?.outcome ?? target.outcome ?? (report ? 'pass' : target.state);
            const line = (report?.summary ?? target.summary ?? target.reason ?? target.brief).replace(/\s+/g, ' ');
            throw new Error(`Task "${target.title ?? key}" has finished: ${outcome}, ${line}. Nothing was delivered.`);
          }
        }
        const message = sendMessage(pool, input, task);
        if (count !== pool.messages.length) commit();
        return message;
      }
      if (action !== 'squad.knowledge') throw new OpenChamberControlError('Only the owner can manage this squad', 403);
      const input = parseSquadInput(action, knowledgeInput, raw);
      if (input.team || input.key) {
        if (!input.team || !input.key || input.knowledge.length !== 1 || !input.knowledge[0]) throw new Error('A team fact is one text under a key: squad.knowledge {team:true,key,text}.');
        store.publishTeam(pool, task, input.key, input.knowledge[0]);
        return { recorded: true };
      }
      if (input.knowledge.length) {
        remember(pool, input.knowledge, task);
        commit();
      }
      return store.page(id, input);
    });
    function publish() {
      if (!updates.length) return;
      for (const { owner, summary } of updates) changed(owner, summary);
      wake();
    }
    async function checkMachines(check: PeerCheck) {
      let next: ReturnType<typeof apply> = check;
      while (next instanceof PeerCheck) {
        checked.set(next.node, await supportsPeers(next.node));
        if (stopped) throw new Error('This squad is closing or finished');
        next = apply();
      }
      publish();
      return next;
    }
    const result = apply();
    if (result instanceof PeerCheck) return checkMachines(result);
    publish();
    return result;
  }

  function redirectPending(poolId: string, fence: string, messageId: number, machine: string) {
    const redirected = store.transaction(save => {
      const target = store.get(poolId);
      const receiver = target && coordinatorTask(target);
      if (!target || !receiver || receiver.attempt?.fence !== fence) return;
      const message = target.messages.find(m => m.id === messageId && m.pending.includes(receiver.key));
      if (!message?.peer?.incoming) return;
      const { squadId, sourceId } = message.peer;
      const source = store.get(storedId(squadId));
      if (!source || source.owner !== target.owner) return;
      const outgoing = source.messages.find(m => m.peer?.squadId === shownId(target.poolId) && !m.peer.incoming &&
        (sourceId ? m.id === sourceId : m.at === message.at && m.text === message.text));
      const receipt = updateReceipt(target, machine);
      markRouted(message, receipt);
      target.messageRevision = target.revision + 1;
      if (outgoing) {
        markRouted(outgoing, receipt);
        source.messageRevision = source.revision + 1;
      }
      routeToLead(source, updateQuestion(source, target, message.text, machine));
      save(target);
      save(source);
      return [source, target];
    });
    for (const pool of redirected ?? []) changed(pool.owner, projection(pool));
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
    const result = kind === 'message' && !message ? memberResult(pool, attempt) : undefined;
    if (kind === 'message' && !message && !result) return;
    const page = kind === 'knowledge' ? store.page(poolId, { query: '', knowledge: [], after, limit: 32 }) : undefined;
    if (page && page.after === after) return;
    const facts = page?.facts.filter(fact => fact.source !== task.key || fact.attempt !== task.attempts);
    if (!page || facts?.length) {
      const text = page
        ? `New squad facts since ${after}. Read full entries with squad.knowledge after:${after} if needed. ${JSON.stringify(facts?.map(f => ({ id: f.id, source: f.source, text: f.text.slice(0, 240) })))}`
        : result ?? (message?.peer ? peerPrompt(message) : `${task === coordinatorTask(pool) ? 'Latest squad message' : 'Squad message'} #${message?.id} from ${message?.from}. Reply only if needed. ${message?.text}`);
      const id = `msg_${createHash('sha256').update(`${fence}:${kind}:${page?.after ?? message?.id ?? `result:${attempt.updates?.length}`}`).digest('hex').slice(0, 40)}`;
      const input = { directory: placed ? parseNodeKey(placed.directory)?.path ?? placed.directory : pool.directory,
        runId: poolId, sessionId, fence, agentKey: task.key, id, kind, text,
        ...(kind === 'message' && message?.peer?.incoming && !message.peer.answered && { peerRequest: message.peer.squadId }) };
      if (placed) {
        const port = machines();
        if (!port) throw new Error('The worker machine is offline');
        if (kind === 'message' && message?.peer?.incoming) {
          const supported = await supportsPeers(placed.nodeId);
          if (stopped) return;
          const current = store.get(poolId);
          const claim = current && coordinatorTask(current)?.attempt;
          if (claim?.fence !== fence || claim.report || claim.delivered || !current?.messages.some(m => m.id === message.id && m.pending.includes(task.key))) return;
          if (!supported) {
            redirectPending(poolId, fence, message.id, placed.name);
            return true;
          }
        }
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
    const delivered = store.transaction(save => {
      const current = store.get(poolId);
      const claim = current?.tasks.find(t => t.attempt?.fence === fence)?.attempt;
      if (!current || !claim || claim.report || claim.delivered) return;
      if (page) claim.knowledgeAfter = page.after;
      else {
        if (message) {
          const sent = current.messages.find(m => m.id === message.id);
          if (!sent) return;
          sent.pending = sent.pending.filter(key => key !== task.key);
          if (sent.peer?.incoming) sent.peer.deliveredAttempt = task.attempts;
        }
        if (claim.updates?.length === attempt.updates?.length && claim.parked) {
          claim.parked = false;
          delete claim.waitSince;
          delete claim.idleSince;
        }
      }
      save(current);
      return { owner: current.owner, summary: projection(current) };
    });
    if (delivered) changed(delivered.owner, delivered.summary);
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
      if (pool.messages.some(m => m.pending.includes(key)) || memberResult(pool, attempt)) schedule(pool.poolId, attempt.fence, 'message', 0);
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
