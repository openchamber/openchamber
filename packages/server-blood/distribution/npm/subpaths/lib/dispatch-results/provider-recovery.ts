import { z } from 'zod';
import { binding } from '../../native.js';
import { handoff, type ProviderReplacement } from '../../provider-handoff.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { WatchReports } from '../watch/contracts.js';
import { resumeStep } from '../watch/continuation.js';
import { progressEvents, providerFailure, PROVIDER_TIMEOUT, unanswered, type Probe } from '../watch/provider.js';
import { buildDispatchResultMessage, createMessageId } from './message.js';
import type { DispatchEntry, DispatchResultsOptions, WatchedSession } from './runtime.js';
export type { Handoff } from '../../provider-handoff.js';

const optional = z.string().optional();
export const providerState = z.object({
  handoff, attempt: z.number().int().min(0).max(2), progress: z.number(),
  stall: z.object({ since: z.number(), at: z.number(), error: optional, continuation: optional }).optional(),
  prompt: z.object({ id: z.string(), previous: z.string(), continuation: optional }).optional(),
});
type State = z.output<typeof providerState>;
type Turn = Exclude<WatchedSession, { kind: 'deleted' }>;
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
const action = binding<(entry: DispatchEntry, turn: Turn, now: Options['now'], timeout: number, canReplace: boolean) =>
  false | number | 'prompt' | 'probe' | 'fail' | 'replace' | 'resume'>('dispatch.recoveryAction');
const stalled = binding<(state: State, probe: Probe, now: Options['now'], timeout: number) => boolean>('dispatch.recoveryProbe');
const move = binding<(entry: DispatchEntry, next: string, idle: string, prompt: string) => void>('dispatch.recoveryMove');
const promptText = binding<(entry: DispatchEntry, turn: Turn, resume: string) => string | null>('dispatch.recoveryPrompt');
const progress = z.object({ type: z.string(), data: z.object({ sessionID: z.string() }) });

export function createProviderRecovery({ client, watch, now, stopped, hasWork, entries, persist, arm }: Options) {
  let replace: ProviderReplacement | undefined;
  let detach: (() => void) | undefined;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const tracked = new Map<string, DispatchEntry>();
  const checkpoints = new Map<string, number>();
  const current = (entry: DispatchEntry) => !stopped() && entries.get(entry.id) === entry;
  function schedule(entry: DispatchEntry, delay: number) {
    if (stopped()) return;
    clearTimeout(timers.get(entry.id));
    const timer = setTimeout(() => {
      timers.delete(entry.id);
      if (current(entry) && entry.provider) return arm(entry.sessionId);
      if (tracked.get(entry.sessionId) === entry) tracked.delete(entry.sessionId);
      checkpoints.delete(entry.id);
    }, Math.max(0, delay));
    timer.unref?.();
    timers.set(entry.id, timer);
    tracked.set(entry.sessionId, entry);
  }
  function listen(hub: DispatchResultsOptions['globalEventHub']) {
    detach?.();
    detach = hub.subscribeEvent(({ payload, nodeId, spaceId }) => {
      if (nodeId || spaceId) return;
      const event = progress.safeParse(payload).data;
      if (!event || !progressEvents.has(event.type)) return;
      const entry = tracked.get(event.data.sessionID);
      const state = entry?.provider;
      if (!entry || !state || !current(entry)) return;
      state.progress = now();
      if (!state.stall && state.progress - (checkpoints.get(entry.id) ?? entry.dispatchedAt) < 60000) return;
      delete state.stall;
      checkpoints.set(entry.id, state.progress);
      void persist([entry.id]).catch(() => checkpoints.delete(entry.id));
    });
  }
  async function check(entry: DispatchEntry, turn: Turn) {
    const { provider: state, sessionId, parentSessionId: owner } = entry;
    if (!client || !state) return false;
    const valid = () => current(entry) && entry.provider === state;
    const step = action(entry, turn, now, PROVIDER_TIMEOUT, !!replace);
    if (step === false) return false;
    if (typeof step === 'number') { schedule(entry, step); return false; }
    if (step === 'prompt' && state.prompt) {
      const { id, previous } = state.prompt;
      if (previous !== sessionId) watch?.replaceChild?.(owner, previous, sessionId);
      if (!valid()) return true;
      const text = promptText(entry, turn, resumeStep);
      const { agent } = state.handoff;
      if (text !== null) await client().session.prompt({ sessionID: sessionId, id, text, ...(agent && { agent }),
        metadata: { openchamber: { promptedBy: { sessionID: owner } } } });
      delete state.prompt;
      state.progress = now();
      await persist([entry.id]);
      schedule(entry, PROVIDER_TIMEOUT);
      arm(sessionId);
      return true;
    }
    if (step === 'probe') {
      schedule(entry, 60000);
      if (await hasWork(sessionId, turn.active)) return false;
      const probe = await unanswered(client(), sessionId, now());
      if (!valid()) return true;
      if (!stalled(state, probe, now, PROVIDER_TIMEOUT)) return false;
      await persist([entry.id]);
      if (valid() && state.stall) await client().session.interrupt({ sessionID: sessionId });
      arm(sessionId, 1000);
      return true;
    }
    if (turn.kind !== 'ended' || !turn.newestIdleId || !state.stall) return false;
    if (step === 'fail') {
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
    const next = step === 'replace' && replace ? await replace(owner, state.handoff) : sessionId;
    if (!valid()) return true;
    tracked.delete(sessionId);
    move(entry, next, turn.newestIdleId, createMessageId(now()));
    await persist([entry.id]);
    arm(next);
    return true;
  }
  return {
    listen, check,
    setReplacement(callback: ProviderReplacement) { replace = callback; },
    track(entry: DispatchEntry) {
      if (client && entry.provider && !entry.remoteOwner) schedule(entry, entry.provider.progress + PROVIDER_TIMEOUT - now());
    },
    stop() {
      detach?.();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      tracked.clear();
      checkpoints.clear();
    },
  };
}
