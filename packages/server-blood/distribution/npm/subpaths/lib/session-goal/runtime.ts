import { binding } from '../../native.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { assertPromptResponse } from '../opencode/prompt-response.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { isOperatorChildSession, sessionParentId } from '../session-lineage.js';
import { hasProperties, isNumber, isRecord, isString } from '../shared/object-guards.js';
import { createGoalAudit } from './audit-runner.js';
import { readAuditTimeoutMs, readGoalSettingsFile } from './audit-timeout.js';
import { buildContinuationPrompt } from './continuation.js';
import { extractAbortedAssistant, extractArchivedSession, extractSessionStatus, extractSessionUpdate, isArchivedSession } from './events.js';
import { createGoalInterruptions, type GoalTick } from './interruption.js';
import { GOAL_OBJECTIVE_CHAR_LIMIT, readObjective } from './objectives.js';
import { createGoalRecovery } from './recovery.js';
import type { JsonValue } from '../shared/json-values.js';
import type { RunningSessionShell, RunningSessionJob } from '../../../contracts/lib/opencode/session-activity.js';
import type * as API from '../../../contracts/lib/session-goal/runtime.js';
export type * from '../../../contracts/lib/session-goal/runtime.js';

type Goal = API.SessionGoal;
type Audit = ReturnType<typeof createGoalAudit>;
type History = {
  tail?: string;
  wait?: 'note' | 'reply';
  info?: Parameters<Audit>[0]['lastAssistantInfo'];
  text: string;
  round: number;
  error: boolean;
};
type Counter = 'failures' | 'activityFailures' | 'replyWaits';
type Attempt = GoalTick & Record<Counter, number> & { audit?: AbortController };
type Schedule = { timer?: NodeJS.Timeout; directory: string; delay: number };
type Request = { directory?: string; text?: string; query?: Record<string, string>; signal?: AbortSignal };
type GoalHeaders = { Accept: string; 'Content-Type'?: string };
const parse = binding<(session: Parameters<typeof API.parseGoalMetadata>[0], limit: number) =>
  ReturnType<typeof API.parseGoalMetadata>>('core.goalParse');
export const parseGoalMetadata: typeof API.parseGoalMetadata = session => parse(session, GOAL_OBJECTIVE_CHAR_LIMIT);
export const normalizeMaxAutoTurns = binding<typeof API.normalizeMaxAutoTurns>('core.goalLimit');
const history = binding<(messages: JsonValue[], goal?: Goal) => History>('core.goalHistory');
const decide = binding<(goal: Goal, messages: History, limit: number, audit?: Awaited<ReturnType<Audit>>) =>
  Partial<Goal> | null>('core.goalDecision');
const working = binding<(jobs: RunningSessionShell[] | RunningSessionJob[], id?: string, start?: number, now?: number) => boolean>('core.goalJobs');
const retry = binding<(attempt: Attempt, key: Counter, interval: number) => number | Partial<Goal>>('core.goalRetry');
const kickoff = binding<(goal: Goal | null, delay: number, auditing: boolean) => number | null | undefined>('core.goalKickoff');
const directoryOf = (row: JsonValue | undefined) =>
  isRecord(row) && isRecord(row.location) && isString(row.location.directory) ? row.location.directory : '';

export const createSessionGoalRuntime: typeof API.createSessionGoalRuntime = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, getSmallModelService, emitGoalNotification,
  classifierEndpoint = async () => null, jev = null, getAuditTimeoutMs = readAuditTimeoutMs,
  getChecker = () => readGoalSettingsFile().sessionGoalChecker === 'classifier' ? 'classifier' : 'small-model',
  getMaxAutoTurns = () => {
    const value = readGoalSettingsFile().sessionGoalMaxAutoTurns;
    return normalizeMaxAutoTurns(isNumber(value) ? value : undefined);
  },
  isEnabled = () => readGoalSettingsFile().sessionGoalEnabled !== false,
  idleQuietMs = 3000, kickoffQuietMs = 3000, recheckMs = 15000, persistSessionGoal = null, readSessionMetadata = null,
}) => {
  const audit = createGoalAudit({ getChecker, getAuditTimeoutMs, getSmallModelService, classifierEndpoint, jev });
  const probe = createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, timeoutMs: 10000 });
  const timers = new Map<string, Schedule>();
  const running = new Set<string>();
  const attempts = new Map<string, Attempt>();
  const stops = createGoalInterruptions({ persistSessionGoal, parseGoalMetadata, recheckMs, onSettled: rearm });
  const read = async (id: string) => parseGoalMetadata({ metadata: await readSessionMetadata?.(id) });
  const tracked = (id: string) => running.has(id) || timers.has(id);
  const wired = !!persistSessionGoal && !!readSessionMetadata;
  let stopped = false;
  let parked = false;

  async function request(path: string, { directory, text, query, signal }: Request = {}) {
    const params = new URLSearchParams(query);
    if (directory) params.set('directory', directory);
    const base = buildOpenCodeUrl(path, '');
    const timeout = AbortSignal.timeout(10000);
    const method = text === undefined ? 'GET' : 'POST';
    const headers: GoalHeaders = { Accept: 'application/json' };
    if (text !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(params.size ? `${base}?${params}` : base, {
      method, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { ...headers, ...getOpenCodeAuthHeaders() },
      body: text === undefined ? undefined : JSON.stringify({ text }),
    });
    if (method === 'POST') await assertPromptResponse(response, 'session.prompt');
    else if (!response.ok) throw new Error(`OpenCode ${method} ${path} failed with ${response.status}`);
    const result: JsonValue = await response.json().catch(() => null);
    return unwrapOpenCodeResponse(result);
  }
  function clear(id: string) {
    clearTimeout(timers.get(id)?.timer);
    timers.delete(id);
  }
  function drop(id: string) {
    attempts.get(id)?.audit?.abort();
    attempts.delete(id);
    clear(id);
  }
  function pause(id: string, directory: string, reason: 'abort' | 'archive') {
    drop(id);
    stops.pause(id, directory, reason);
  }
  function rearm(id: string) {
    const job = timers.get(id);
    if (job && !job.timer && !running.has(id) && !stops.hasPending(id)) arm(id, job.directory, job.delay);
  }
  function arm(id: string, directory: string, delay: number) {
    clear(id);
    const job: Schedule = { directory, delay };
    job.timer = setTimeout(() => {
      if (stopped) return;
      delete job.timer;
      if (running.has(id) || stops.hasPending(id)) return;
      timers.delete(id);
      running.add(id);
      void tick(id, directory).catch(error => console.warn('[session-goal] tick failed:', error?.message || error)).finally(() => {
        running.delete(id);
        stops.finishTick(id);
        if (timers.has(id)) rearm(id);
        else attempts.delete(id);
      });
    }, delay).unref();
    timers.set(id, job);
  }
  async function tick(sessionId: string, directory: string) {
    if (!isEnabled()) return;
    const limit = getMaxAutoTurns();
    const attempt: Attempt = attempts.get(sessionId) ?? { failures: 0, activityFailures: 0, replyWaits: 0 };
    attempts.set(sessionId, attempt);
    stops.startTick(sessionId, attempt);
    const isCurrent = () => !stopped && attempts.get(sessionId) === attempt;
    const path = `/api/session/${encodeURIComponent(sessionId)}`;
    const later = (delay = recheckMs) => arm(sessionId, directory, delay);
    async function write(goal: Goal, patch: Partial<Goal>) {
      const current = await read(sessionId);
      if (current?.id !== goal.id || current.status !== 'active' || !isCurrent()) return null;
      const next = { ...current, ...patch, updatedAt: Date.now() };
      if (!patch.status) next.turnsUsed++;
      const saved = await persistSessionGoal?.(sessionId, directory, next, metadata => {
        const latest = parseGoalMetadata({ metadata });
        return latest?.id === goal.id && latest.status === 'active' && isCurrent();
      });
      if (saved === false) return null;
      const status = patch.status;
      if (status === 'blocked' || status === 'complete' || status === 'budgetLimited') {
        console.log(`[session-goal] ${sessionId} settled as ${status} (${next.statusReason})`);
        try { emitGoalNotification?.({ sessionId, directory, status, goal: next }); }
        catch (error) { console.warn('[session-goal] notification failed:', (hasProperties(error) && error.message) || error); }
      }
      return next;
    }
    async function failed(key: Counter, goal?: Goal) {
      if (!isCurrent()) return;
      const action = retry(attempt, key, recheckMs);
      if (isNumber(action)) return later(action);
      const target = goal ?? await read(sessionId);
      if (target?.status === 'active' && isCurrent()) await write(target, action);
      if (key === 'failures' && isCurrent()) attempts.delete(sessionId);
    }
    async function recent(goal?: Goal) {
      const page = await request(`${path}/message`, { directory, query: { limit: '40' } }).catch(() => null);
      return isRecord(page) && Array.isArray(page.data) ? history(page.data, goal) : null;
    }
    const session = await request(path, { directory }).catch(error => {
      console.warn(`[session-goal] session fetch failed: ${error?.message || error}`);
      return null;
    });
    if (!isCurrent()) return;
    if (!isRecord(session) && !Array.isArray(session)) return failed('failures');
    attempt.failures = 0;
    if (sessionParentId(session) && !isOperatorChildSession(session)) return;
    const goal = await read(sessionId);
    if (!isCurrent() || goal?.status !== 'active') return;
    const resumed = goal.statusReason === 'resumed';
    if (isArchivedSession(session) && !resumed) return pause(sessionId, directory, 'archive');
    attempt.goalId = goal.id;
    const stored = goal.objectiveFile && await readObjective(sessionId);
    if (goal.objectiveFile && !stored) {
      const fallback = goal.objective ? ', using inline fallback' : ' and no inline fallback';
      console.warn(`[session-goal] ${sessionId} objective file unreadable${fallback}`);
    }
    const objective = stored || goal.objective;
    if (!objective) return;
    const unavailable = () => failed('activityFailures', goal);
    const statuses = await probe.fetchActiveSessionStatuses();
    if (!isCurrent()) return;
    if (!statuses) return unavailable();
    if (statuses[sessionId]) {
      attempt.activityFailures = attempt.replyWaits = 0;
      if (goal.auditFailStreak) later();
      return;
    }
    const jobs = await probe.fetchRunningBackgroundJobs(sessionId);
    if (!isCurrent()) return;
    if (jobs === null) return unavailable();
    const children = (jobs && working(jobs)) || await probe.hasWorkingChildren(sessionId, statuses);
    if (!isCurrent()) return;
    if (children === null) return unavailable();
    if (children) { attempt.activityFailures = 0; return later(); }
    const messages = await recent(goal);
    if (!isCurrent()) return;
    if (!messages) return unavailable();
    if (messages.wait === 'note' && !goal.auditFailStreak && !resumed) return;
    if (messages.wait) return failed('replyWaits', goal);
    if (!messages.info) return;
    if (!resumed && !messages.error) {
      const dir = directoryOf(session) || directory;
      const shells = jobs ? await probe.fetchRunningBackgroundJobs(sessionId) : dir ? await probe.fetchRunningShells(dir) : null;
      if (!isCurrent()) return;
      if (!shells) return unavailable();
      attempt.activityFailures = 0;
      if (working(shells, jobs ? undefined : sessionId, messages.round, Date.now())) return later();
    }
    let patch = decide(goal, messages, limit);
    if (!patch) {
      const controller = new AbortController();
      attempt.audit = controller;
      try {
        const result = await audit({ objective, assistantText: messages.text, lastAssistantInfo: messages.info, lifecycle: controller.signal, directory });
        if (!isCurrent() || controller.signal.aborted) return;
        patch = decide(goal, messages, limit, result);
        if (!result && patch?.auditFailStreak) {
          console.warn(`[session-goal] ${sessionId} progress check unavailable, continuing unchecked (${patch.auditFailStreak}/2)`);
        }
      } finally { delete attempt.audit; }
    }
    if (!patch) return;
    const written = await write(goal, patch);
    if (written && patch.status === 'paused') console.log(`[session-goal] ${sessionId} paused after user abort`);
    if (patch.status) return;
    if (!written) {
      console.log('[session-goal] goal changed during tick, dropping continuation');
      return;
    }
    try {
      await stops.sendReserved({
        sessionId, directory, attempt, written, isCurrent,
        confirmTail: async () => (await recent())?.tail === messages.tail,
        async send() {
          const budget = written.tokenBudget ? `/${written.tokenBudget}` : '';
          console.log(`[session-goal] continuing ${sessionId} (turn ${written.turnsUsed}/${limit}, tokens ${written.tokensUsed}${budget})`);
          await request(`${path}/prompt`, { directory, text: buildContinuationPrompt({ ...written, objective }) });
        },
      });
    } finally { if (written.auditFailStreak && isCurrent()) later(); }
  }

  const recovery = createGoalRecovery({
    fetchSessions: (query, signal) => request('/api/session', { query, signal }),
    isTracked: tracked, canRun: () => !stopped && wired && isEnabled(),
    isActiveGoal: session => parseGoalMetadata(session)?.status === 'active',
    arm: (id, dir) => arm(id, dir, kickoffQuietMs), warn: (message, error) => console.warn(message, (hasProperties(error) && error.message) || error),
  });
  return {
    async notifyGoalChanged(id, directory, metadata) {
      if (stopped || !wired) return;
      const goal = parseGoalMetadata({ metadata });
      stops.notifyGoalChanged(id, goal);
      const delay = kickoff(goal, kickoffQuietMs, !!attempts.get(id)?.audit);
      if (delay === undefined) return;
      stops.cancelPause(id);
      drop(id);
      if (delay === null) return;
      const dir = directory || directoryOf(await request(`/api/session/${encodeURIComponent(id)}`).catch(() => null));
      if (!stopped && !timers.has(id)) arm(id, dir, delay);
    },
    processPayload(raw, hint = '') {
      if (stopped) return;
      if (!wired) {
        if (!parked) console.log('[session-goal] parked: no session metadata store is wired, so goal progress cannot be saved');
        parked = true;
        return;
      }
      const payload = isRecord(raw) ? raw : undefined;
      const abort = extractAbortedAssistant(payload);
      if (abort && !stops.isSupersededStop(abort.sessionId)) return pause(abort.sessionId, hint, 'abort');
      const archived = extractArchivedSession(payload);
      if (archived) return pause(archived, hint, 'archive');
      const status = extractSessionStatus(payload);
      if (status) {
        const { sessionId: id, type } = status;
        stops.notifyStatus(id, type);
        drop(id);
        if (type === 'idle') return arm(id, status.directory || hint, idleQuietMs);
        void read(id).then(goal => {
          if (!stopped && goal?.status === 'active' && goal.auditFailStreak && !timers.has(id)) arm(id, status.directory || hint, recheckMs);
        }).catch(() => undefined);
        return;
      }
      const update = extractSessionUpdate(payload);
      if (!update || update.parentID || tracked(update.sessionId)) return;
      void read(update.sessionId).then(goal => {
        const delay = kickoff(goal, kickoffQuietMs, false);
        if (!stopped && delay != null && !tracked(update.sessionId)) arm(update.sessionId, update.directory || hint, delay);
      }).catch(() => undefined);
    },
    recoverActiveGoals: recovery.recover, cancelRecovery: recovery.cancel,
    hasLiveWork: () => running.size > 0 || timers.size > 0,
    stop() {
      stopped = true;
      recovery.cancel();
      for (const id of timers.keys()) clear(id);
      for (const id of attempts.keys()) drop(id);
      stops.stop();
    },
  };
};
