import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { WatchReports } from '../watch/contracts.js';
import { resumeStep } from '../watch/continuation.js';
import { progressEvents, providerFailure, PROVIDER_TIMEOUT, unanswered } from '../watch/provider.js';
import { buildDispatchResultMessage, createMessageId } from './message.js';
import type { DispatchEntry, DispatchResultsOptions, WatchedSession } from './runtime.js';

const handoff = z.object({
  text: z.string(), directory: z.string(), title: z.string().optional(), authority: z.string().optional(),
  model: z.string().optional(), agent: z.string().optional(), variant: z.string().optional(),
});
export type Handoff = z.infer<typeof handoff>;
export const providerState = z.object({
  handoff, attempt: z.number().int().min(0).max(2), progress: z.number(),
  stall: z.object({ since: z.number(), at: z.number(), error: z.string().optional(), continuation: z.string().optional() }).optional(),
  prompt: z.object({ id: z.string(), previous: z.string(), continuation: z.string().optional() }).optional(),
});
type Replacement = (owner: string, assignment: Handoff) => Promise<string>;
interface Options {
  client: (() => SessionClient) | undefined;
  watch: WatchReports | undefined;
  now: () => number;
  stopped: () => boolean;
  hasWork: (sessionId: string, active: ReadonlySet<string>) => Promise<boolean>;
  entries: Map<string, DispatchEntry>;
  persist: (ids: string[]) => Promise<void>;
  arm: (session: string, delay?: number) => void;
}

export function createProviderRecovery({ client, watch, now, entries, persist, arm, stopped, hasWork }: Options) {
  let replace: Replacement | undefined;
  let unsubscribe: (() => void) | undefined;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const tracked = new Map<string, DispatchEntry>();
  const checkpoint = new Map<string, number>();
  const schedule = (entry: DispatchEntry, delay: number) => {
    if (stopped()) return;
    clearTimeout(timers.get(entry.id));
    const timer = setTimeout(() => {
      timers.delete(entry.id);
      if (entries.get(entry.id) === entry && entry.provider && !stopped()) arm(entry.sessionId);
      else {
        if (tracked.get(entry.sessionId) === entry) tracked.delete(entry.sessionId);
        checkpoint.delete(entry.id);
      }
    }, Math.max(0, delay));
    timer.unref?.();
    timers.set(entry.id, timer);
    tracked.set(entry.sessionId, entry);
  };
  const listen = (hub: DispatchResultsOptions['globalEventHub']) => {
    unsubscribe?.();
    unsubscribe = hub.subscribeEvent(({ payload, nodeId, spaceId }) => {
      if (nodeId || spaceId || !isRecord(payload) || !isString(payload.type) || !progressEvents.has(payload.type)
        || !isRecord(payload.data) || !isString(payload.data.sessionID)) return;
      const entry = tracked.get(payload.data.sessionID);
      const state = entry?.provider;
      if (!entry || !state || entries.get(entry.id) !== entry || stopped()) return;
      state.progress = now();
      if (state.stall || state.progress - (checkpoint.get(entry.id) ?? entry.dispatchedAt) >= 60000) {
        delete state.stall;
        checkpoint.set(entry.id, state.progress);
        void persist([entry.id]).catch(() => checkpoint.delete(entry.id));
      }
    });
  };
  const track = (entry: DispatchEntry) => {
    if (client && entry.provider && !entry.remoteOwner) schedule(entry, entry.provider.progress + PROVIDER_TIMEOUT - now());
  };
  const check = async (entry: DispatchEntry, turn: Exclude<WatchedSession, { kind: 'deleted' }>) => {
    const state = entry.provider;
    const { sessionId, parentSessionId: owner } = entry;
    if (!state || !client || !entry.follow || entry.remoteOwner || turn.ownerId !== owner || entry.outgoing) return false;
    const current = () => !stopped() && entries.get(entry.id) === entry && entry.provider === state;
    if (state.prompt) {
      const { previous, id } = state.prompt;
      if (previous !== sessionId) watch?.replaceChild?.(owner, previous, sessionId);
      if (!current()) return true;
      const { agent } = state.handoff;
      const text = previous === sessionId ? resumeStep
        : `${state.handoff.text}\n\n${state.prompt.continuation ?? `Previous attempt stalled. Session: ${previous}. ${resumeStep}`}`;
      const landed = turn.kind === 'ended' && turn.records.some(record => isRecord(record) && record.id === id);
      if (!landed && turn.kind !== 'running') {
        await client().session.prompt({ sessionID: sessionId, id, text, ...(agent && { agent }),
          metadata: { openchamber: { promptedBy: { sessionID: owner } } } });
      }
      delete state.prompt;
      state.progress = now();
      await persist([entry.id]);
      schedule(entry, PROVIDER_TIMEOUT);
      arm(sessionId);
      return true;
    }
    if (turn.kind === 'running') {
      const remaining = state.progress + PROVIDER_TIMEOUT - now();
      if (remaining > 0) {
        schedule(entry, remaining);
        return false;
      }
      schedule(entry, 60000);
      if (entry.held || (turn.report && turn.report.at >= state.progress) || await hasWork(sessionId, turn.active)) return false;
      const probe = await unanswered(client(), sessionId, now());
      if (!current()) return true;
      if (probe === 'busy') state.progress = now();
      if (!probe || probe === 'busy' || probe === 'retry' || now() - state.progress < PROVIDER_TIMEOUT) return false;
      state.stall ??= { ...probe, since: Math.max(state.progress, probe.since) };
      await persist([entry.id]);
      if (current() && state.stall) await client().session.interrupt({ sessionID: sessionId });
      arm(sessionId, 1000);
      return true;
    }
    if (!state.stall || !turn.newestIdleId || turn.newestIdleId === entry.afterIdleId) return false;
    const idle = turn.records.find(r => isRecord(r) && r.id === turn.newestIdleId);
    if (!isRecord(idle) || idle.outcome !== 'interrupted' || turn.report && turn.report.at >= state.stall.since) {
      delete state.stall;
      return false;
    }
    if (state.attempt >= 2 || (state.attempt === 1 && !replace)) {
      const reason = providerFailure(state.stall);
      entry.messageId = createMessageId(now());
      entry.targetIdleId = turn.newestIdleId;
      entry.outgoing = buildDispatchResultMessage({ sessionId, title: turn.title, status: 'failed',
        outcome: { state: 'error', errorMessage: reason, text: '' }, body: reason, wakesLead: true });
      delete entry.provider;
      await persist([entry.id]);
      arm(sessionId);
      return true;
    }
    const next = state.attempt === 1 && replace ? await replace(owner, state.handoff) : sessionId;
    if (!current()) return true;
    tracked.delete(sessionId);
    entry.sessionId = next;
    entry.afterIdleId = next === sessionId ? turn.newestIdleId : null;
    entry.awaitingTurn = true;
    delete entry.asked;
    delete entry.completedAssignment;
    delete entry.episode;
    delete entry.waiting;
    delete entry.reportAt;
    state.attempt++;
    state.prompt = { id: createMessageId(now()), previous: sessionId, continuation: state.stall.continuation };
    delete state.stall;
    await persist([entry.id]);
    arm(next);
    return true;
  };
  return { check, listen, track, setReplacement: (callback: Replacement) => { replace = callback; },
    stop() {
      unsubscribe?.();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      checkpoint.clear();
      tracked.clear();
    } };
}
