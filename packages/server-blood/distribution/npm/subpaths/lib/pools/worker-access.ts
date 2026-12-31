import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import type { JsonValue } from '../shared/json-values.js';
import { knowledgeInput, messageInput, type Pool } from './contracts.js';
import { parseSquadInput } from './input.js';
import { noticeBody } from './mailbox.js';
import { messagePage, pageInput, PeerCheck, peerMessage, sendMessage } from './messaging.js';
import { shownId, storedId } from './names.js';
import { projection, remember } from './queue.js';
import { resultInput, taskResults } from './results.js';
import { composeResult, manualBatches, unitStatus } from './unit-result.js';
import type * as API from '../../../contracts/lib/pools/worker-access.js';

type Options = Parameters<typeof API.createWorkerAccess>[0];
type Store = Options['store'];
type Kind = 'knowledge' | 'message';
const ports = { OpenChamberControlError, parseSquadInput, messageInput, knowledgeInput, resultInput, pageInput, composeResult, manualBatches,
  unitStatus, taskResults, messagePage, sendMessage, peerMessage, remember, createMessageId, shownId, storedId };
const batch = z.strictObject({ batch: z.number().int().positive() });
const unit = z.strictObject({ view: z.literal('unit') });
const instruction = messageInput.pick({ text: true });
const peer = instruction.extend({ peer: z.string().min(1) });
type Query = {
  session: string; id: string; action: string; raw: JsonValue; remote: API.Remote | undefined; poolFence: string | undefined;
  checked: Map<string, boolean>; status: Options['status']; batch: number | undefined; unit: boolean;
  instruction: z.infer<typeof instruction> | undefined; peer: z.infer<typeof peer> | undefined;
};
type Notice = { sessionId: string; placed: NonNullable<Pool['tasks'][number]['attempt']>['placed']; agentKey: string;
  updates?: number; after?: number; messageId?: number; incoming?: boolean; seed: string | number; text: string | undefined };
const access = binding<(api: typeof ports, store: Store, pool: Pool | null, query: Query, commit: (pool: Pool) => void) =>
  API.SquadAccess | PeerCheck>('squadPool.access');
const compose = binding<(store: Store, pool: Pool | null, fence: string, kind: Kind) => Notice | undefined>('squadPool.notice');
const current = binding<(pool: Pool | null, fence: string, notice: Notice) => boolean>('squadPool.noticeCurrent');
const settle = binding<(pool: Pool | null, fence: string, notice: Notice) => boolean>('squadPool.noticeDone');
const notices = binding<(pool: Pool) => { fence: string; message: boolean; knowledge: boolean }[]>('squadPool.notices');
const redirect = binding<(api: typeof ports, store: Store, pool: Pool | null, fence: string, message: number, machine: string) =>
  [source: Pool, target: Pool] | undefined>('squadPool.redirectPending');

export const createWorkerAccess: typeof API.createWorkerAccess = ({ store, wake, status, changed, postSynthetic, machines, enabled }) => {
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

  function workerAction(session: string, id: string, action: string, raw: JsonValue, remote?: API.Remote, poolFence?: string) {
    const updates: { owner: string; summary: ReturnType<typeof projection> }[] = [];
    const checked = new Map<string, boolean>();
    const query: Query = { session, id, action, raw, remote, poolFence, checked, status, batch: batch.safeParse(raw).data?.batch,
      unit: unit.safeParse(raw).success, instruction: instruction.safeParse(raw).data, peer: peer.safeParse(raw).data };
    const apply = () => store.transaction(save => {
      const pool = store.get(id);
      return access(ports, store, pool, query, subject => {
        if (pool?.state !== 'running' && pool?.state !== 'paused') throw new Error('This squad is closing or finished');
        save(subject);
        updates.push({ owner: subject.owner, summary: projection(subject) });
      });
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

  function redirectPending(poolId: string, fence: string, message: number, machine: string) {
    const pools = store.transaction(save => {
      const result = redirect(ports, store, store.get(poolId), fence, message, machine);
      if (result) {
        save(result[1]);
        save(result[0]);
      }
      return result;
    });
    for (const pool of pools ?? []) changed(pool.owner, projection(pool));
  }

  async function deliver(poolId: string, fence: string, kind: Kind) {
    if (!await enabled() || stopped) return;
    const pool = store.get(poolId);
    const notice = pool && compose(store, pool, fence, kind);
    if (!notice) return;
    const { sessionId, placed, text, messageId } = notice;
    if (text !== undefined) {
      const id = `msg_${createHash('sha256').update(`${fence}:${kind}:${notice.seed}`).digest('hex').slice(0, 40)}`;
      const input = { directory: placed ? parseNodeKey(placed.directory)?.path ?? placed.directory : pool.directory,
        runId: poolId, sessionId, fence, agentKey: notice.agentKey, id, kind, text };
      if (placed) {
        const port = machines();
        if (!port) throw new Error('The worker machine is offline');
        if (notice.incoming && messageId !== undefined) {
          const supported = await supportsPeers(placed.nodeId);
          if (stopped || !current(store.get(poolId), fence, notice)) return;
          if (!supported) {
            redirectPending(poolId, fence, messageId, placed.name);
            return true;
          }
        }
        await port.call(placed.nodeId, { action: 'workflow-agent.pool-notice', input });
      } else {
        const outcome = await sendSyntheticWithConflictRecovery(id, {
          isCurrent: () => !stopped && Boolean(store.get(poolId)?.tasks.some(({ attempt }) =>
            attempt?.fence === fence && !attempt.delivered && !attempt.report)),
          send: messageID => postSynthetic(sessionId, noticeBody({ ...input, id: messageID })),
          onConflict: event => console.warn(formatSyntheticConflictWarning('pools-worker', { sessionID: sessionId, entityId: poolId }, event)),
        });
        if (outcome === 'aborted') return;
      }
    }
    if (stopped) return;
    const delivered = store.transaction(save => {
      const latest = store.get(poolId);
      if (!latest || !settle(latest, fence, notice)) return;
      save(latest);
      return { owner: latest.owner, summary: projection(latest) };
    });
    if (delivered) changed(delivered.owner, delivered.summary);
    return true;
  }

  function schedule(poolId: string, fence: string, kind: Kind, delay: number) {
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
        schedule(poolId, fence, kind, 10_000);
      });
    };
    if (!delay) return run();
    const timer = setTimeout(run, delay);
    timer.unref?.();
    timers.set(key, timer);
  }

  return {
    workerAction,
    flush(pool) {
      for (const { fence, message, knowledge } of notices(pool)) {
        if (message) schedule(pool.poolId, fence, 'message', 0);
        if (knowledge) schedule(pool.poolId, fence, 'knowledge', 2000);
      }
    },
    shutdown() {
      stopped = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
};
