import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { extractSessionStatusUpdate } from './session-events.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from './synthetic-conflict.js';
import type * as API from '../../../contracts/lib/opencode/session-runtime.js';
export type * from '../../../contracts/lib/opencode/session-runtime.js';

type Runtime = ReturnType<typeof API.createSessionRuntime>;
type Method<Name extends keyof Runtime> = (state: State, ...args: Parameters<Runtime[Name]>) => ReturnType<Runtime[Name]>;
type Timer = ReturnType<typeof setTimeout>;
type Phase = ReturnType<Runtime['getSessionActivitySnapshot']>[string]['type'];
interface Resume { id: string; attempted: boolean; rotated?: boolean }
interface ResumeCheck { timer: Timer | null; attempt: number; resume: Resume }
type ReadToken = Record<string, never>;
interface ReadPlan { ids: string[]; formsOnly: Set<string>; changes: Map<string, Set<string>> }
type Snapshot = Awaited<ReturnType<API.ReadLocalPendingRequests>>;
interface State extends Pick<API.SessionRuntimeDependencies, 'broadcastEvent' | 'onWorkChanged'> {
  phases: Map<string, { phase: Phase; updatedAt: number }>;
  cooldowns: Map<string, Timer>;
  states: Map<string, API.SessionState>;
  starts: Map<string, { startedAt: number; running: boolean }>;
  reads: Map<string, ReadToken>;
  timers: Map<string, ResumeCheck>;
  resumes: Map<string, Resume>;
  messages: Map<string, string>;
  contexts: Map<string, API.SessionContextReading>;
  isolated: Map<string, string>;
  pending: Map<string, object>;
  asked: Map<string, number>;
  active: Set<string>;
  deleted: Map<string, number>;
  changes?: ReadPlan['changes'];
  cool: (sessionId: string) => Timer;
  readTurn?: (sessionId: string, token: ReadToken) => void;
  resumeLater?: (sessionId: string, check: ResumeCheck) => Timer;
  messageId: () => string;
}

const apply = binding<(state: State, input: Parameters<Runtime['processOpenCodeSsePayload']>[0], spaceId: string | null,
  status: typeof extractSessionStatusUpdate) => void>('core.sessionEvent');
const cooled = binding<(state: State, sessionId: string) => void>('core.sessionCooled');
const turnRead = binding<(state: State, sessionId: string, token: ReadToken, startedAt: number | null) => void>('core.sessionTurnRead');
const page = binding<Method<'trackWaitingPage'>>('core.sessionPage');
const adopt = binding<Method<'adoptRunningSessions'>>('core.sessionAdopt');
const remote = binding<Method<'replaceRemotePendingRequests'>>('core.sessionRemote');
const confirm = binding<Method<'confirmRemoteStatus'>>('core.sessionConfirm');
const plan = binding<(state: State) => ReadPlan>('core.sessionReadPlan');
const merge = binding<(state: State, plan: ReadPlan, snapshot: Snapshot) => Set<string>>('core.sessionReadMerge');
const reset = binding<Method<'resetAllSessionActivityToIdle'>>('core.sessionReset');
const interrupt = binding<Method<'interruptBusySessionsAfterRestart'>>('core.sessionInterrupt');
const resumeDue = binding<(state: State, sessionId: string, check: ResumeCheck) => boolean>('core.sessionResumeDue');
const resumeFailed = binding<<E>(state: State, sessionId: string, check: ResumeCheck, error: E) => boolean>('core.sessionResumeFailed');
const canContinue = binding<Method<'canContinueLocalSession'>>('core.sessionCanContinue');
const runnable = binding<Method<'hasRunnableSession'>>('core.sessionRunnable');
const workingIn = binding<Method<'hasActiveLocalSessionIn'>>('core.sessionWorkingIn');
const states = binding<Method<'getSessionStateSnapshot'>>('core.sessionStates');
const phases = binding<Method<'getSessionActivitySnapshot'>>('core.sessionPhases');
const pending = binding<Method<'getPendingBlockingRequestsSnapshot'>>('core.sessionPending');
const sweep = binding<(state: State) => void>('core.sessionSweep');

export const RESTART_RESUME_GRACE_MS: typeof API.RESTART_RESUME_GRACE_MS = 60 * 1000;
const RETRY_MS = 15 * 1000;
const TIMEOUT_MS = 15 * 1000;
const TEXT = 'OpenChamber restarted OpenCode while a response was still running. Continue from where you left off without repeating completed work.';

export const createSessionRuntime: typeof API.createSessionRuntime = ({
  broadcastEvent, onWorkChanged, readTurnStart = null, buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl = fetch,
}) => {
  const state: State = {
    broadcastEvent, onWorkChanged, phases: new Map(), cooldowns: new Map(), states: new Map(), starts: new Map(), reads: new Map(),
    timers: new Map(), resumes: new Map(), messages: new Map(), contexts: new Map(), isolated: new Map(), pending: new Map(),
    asked: new Map(), active: new Set(), deleted: new Map(),
    cool: id => setTimeout(() => cooled(state, id), 2000),
    messageId: () => createMessageId(Date.now()),
  };
  if (readTurnStart) {
    state.readTurn = (id, token) => {
      void Promise.resolve().then(() => readTurnStart(id)).catch(() => null).then(startedAt => turnRead(state, id, token, startedAt));
    };
  }
  if (buildOpenCodeUrl && getOpenCodeAuthHeaders) {
    const post = async (sessionId: string, id: string) => {
      const response = await fetchImpl(buildOpenCodeUrl(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, ''), {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...getOpenCodeAuthHeaders() },
        body: JSON.stringify({ id, text: TEXT, resume: true, delivery: 'steer', metadata: { notice: 'opencode-restart' } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) {
        throw Object.assign(new Error(`OpenCode restart continuation failed with ${response.status}`), { status: response.status });
      }
    };
    const resume = async (sessionId: string, check: ResumeCheck) => {
      if (!resumeDue(state, sessionId, check)) return;
      const current = () => state.timers.get(sessionId) === check;
      const { resume: held } = check;
      try {
        const outcome = await sendSyntheticWithConflictRecovery(held.id, {
          isCurrent: current,
          send: id => post(sessionId, id),
          rotateId: held.rotated ? undefined : async () => {
            if (!current()) return null;
            held.rotated = true;
            held.id = state.messageId();
            return held.id;
          },
          onConflict: event => console.warn(formatSyntheticConflictWarning('session-runtime', { sessionID: sessionId }, event)),
        });
        if (outcome !== 'aborted' && current()) state.timers.delete(sessionId);
      } catch (error) {
        if (resumeFailed(state, sessionId, check, error)) check.timer = setTimeout(() => void resume(sessionId, check), RETRY_MS);
      }
    };
    state.resumeLater = (id, check) => setTimeout(() => void resume(id, check), RESTART_RESUME_GRACE_MS);
  }
  const cleanup = setInterval(() => sweep(state), 60 * 60 * 1000);

  return {
    processOpenCodeSsePayload: (input, { spaceId = null } = {}) => apply(state, input, spaceId, extractSessionStatusUpdate),
    adoptRunningSessions: (ids, readAt) => adopt(state, ids, readAt),
    getRunningTurnStart(id) {
      const turn = state.starts.get(id);
      return turn?.running ? turn.startedAt : null;
    },
    getSessionActivitySnapshot: () => phases(state),
    getActiveSessionCount: () => state.active.size,
    hasRunnableSession: unconfirmed => runnable(state, unconfirmed),
    canContinueLocalSession: id => canContinue(state, id),
    hasActiveLocalSessionIn: ids => workingIn(state, ids),
    async reconcileLocalPendingRequests(read, signal) {
      const reading = plan(state);
      try {
        const snapshot = await read(reading.ids, signal, reading.formsOnly);
        return signal.aborted || state.changes !== reading.changes ? null : merge(state, reading, snapshot);
      } finally {
        if (state.changes === reading.changes) state.changes = undefined;
      }
    },
    getSessionStateSnapshot: (ownOnly = false) => states(state, ownOnly),
    getPendingBlockingRequestsSnapshot: () => pending(state),
    replaceRemotePendingRequests: (origin, requests, readStartedAt) => remote(state, origin, requests, readStartedAt),
    confirmRemoteStatus: (origin, id, status, readStartedAt, needsReplay) => confirm(state, origin, id, status, readStartedAt, needsReplay),
    getSessionContextSnapshot: () => Object.fromEntries(state.contexts),
    isRemoteSession: id => state.isolated.has(id),
    remoteOriginOf: id => state.isolated.get(id),
    trackWaitingPage: change => page(state, change),
    resetAllSessionActivityToIdle: () => reset(state),
    interruptBusySessionsAfterRestart: () => interrupt(state),
    dispose() {
      clearInterval(cleanup);
      for (const timer of state.cooldowns.values()) clearTimeout(timer);
      for (const check of state.timers.values()) clearTimeout(check.timer ?? undefined);
      for (const held of [state.timers, state.resumes, state.messages, state.isolated, state.cooldowns, state.phases, state.states,
        state.pending, state.asked, state.starts, state.reads, state.active, state.deleted]) held.clear();
      state.changes = undefined;
    },
  };
};
