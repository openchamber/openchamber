import { LIMIT_ERROR_TYPES, parseLimitResetAt } from '../limit-failover/policy.js';
import { isNumber, isRecord, isString } from '../shared/object-guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { buildContinuationPrompt } from './continuation.js';
import type { AssistantInfo, SessionGoal } from './runtime.js';

export const LIMIT_POLL_MS = 30 * 60 * 1000;
export const LIMIT_RESUME_BUFFER_MS = 60 * 1000;
export const LIMIT_WAIT_REASON = 'waiting for usage limit reset';

export interface LimitError {
  type: string;
  message: string;
  status: number | null;
  body: string | null;
  retryAfterMs: number | undefined;
}

type ErrorFields = { readonly [key: string]: JsonValue | undefined };

const LIMIT_TEXT = /usage limit|session limit|weekly limit|\b(?:opus|sonnet) limit|subscription limit|rate[ _-]?limit|quota|too many requests/i;
const RESET_TEXT = /resets?\s+(?:at\s+)?(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([^)]+)\))?/i;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const text = (value: JsonValue | undefined) => (isString(value) ? value : '');
const number = (value: JsonValue | undefined) => (isNumber(value) && Number.isFinite(value) ? value : null);

export const readLimitError = (fields: ErrorFields | undefined): LimitError | null => {
  if (!fields) return null;
  const response = fields.response;
  const responseBody = isRecord(response) ? text(response.body) : '';
  return {
    type: text(fields.type) || text(fields.name),
    message: text(fields.message),
    status: number(fields.status) ?? number(fields.statusCode),
    body: responseBody || text(fields.body) || null,
    retryAfterMs: number(fields.retryAfterMs) ?? undefined,
  };
};

export const isUsageLimitError = (error: LimitError | null) => Boolean(error && (
  LIMIT_ERROR_TYPES.has(error.type)
  || error.status === 429
  || LIMIT_TEXT.test(error.message)
  || (error.body !== null && LIMIT_TEXT.test(error.body))
));

const zoneOffsetMs = (timeZone: string, at: number) => {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(at)).map((part) => [part.type, Number(part.value)]));
    const asUtc = Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1, parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0);
    return asUtc - Math.floor(at / 1000) * 1000;
  } catch {
    return null;
  }
};

const to24Hour = (hour: number, meridiem: string | undefined) => {
  if (meridiem === 'pm' && hour < 12) return hour + 12;
  if (meridiem === 'am' && hour === 12) return 0;
  return hour;
};

export const parseResetFromText = (limitText: string | null, after: number): number | null => {
  const match = limitText ? RESET_TEXT.exec(limitText) : null;
  if (!match?.[2]) return null;
  const meridiem = match[4]?.toLowerCase();
  if (!match[3] && !meridiem) return null;
  const hour = to24Hour(Number(match[2]), meridiem);
  const minute = match[3] ? Number(match[3]) : 0;
  if (hour > 23 || minute > 59) return null;
  const weekday = match[1] ? WEEKDAYS.indexOf(match[1].toLowerCase().slice(0, 3)) : -1;
  const zone = match[5]?.trim();
  const offsetAt = (at: number) => (zone ? zoneOffsetMs(zone, at) : null) ?? -new Date(at).getTimezoneOffset() * 60_000;
  const local = new Date(after + offsetAt(after));
  for (let day = 0; day <= 8; day += 1) {
    const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day, hour, minute);
    const candidate = wall - offsetAt(wall);
    if (candidate > after && (weekday < 0 || new Date(wall).getUTCDay() === weekday)) return candidate;
  }
  return null;
};

export const limitResumeAt = (error: LimitError, failedAt: number) => {
  const resetAt = parseLimitResetAt(error, failedAt)
    ?? parseResetFromText(error.message, failedAt)
    ?? parseResetFromText(error.body, failedAt);
  return resetAt !== null ? resetAt + LIMIT_RESUME_BUFFER_MS : failedAt + LIMIT_POLL_MS;
};

const MAX_TIMER_MS = 2 ** 31 - 1;
const LIMIT_RESET_NOTICE = 'The usage limit has reset. Continue the task from where you stopped; do not redo finished work.';

type Accounting = Pick<SessionGoal, 'tokensUsed' | 'tokensBaseline' | 'tokensCommitted' | 'lastAccountedMessageID'>;

interface UsageLimitTurn {
  sessionId: string;
  directory: string;
  goal: SessionGoal;
  error: AssistantInfo['error'];
  lastAssistantInfo: AssistantInfo;
  tailId: string | undefined;
  accounting: Accounting;
  objective: string;
  isCurrent: () => boolean;
}

interface UsageLimitDeps {
  writeGoal: (sessionId: string, directory: string, goalId: string, mutate: (current: SessionGoal) => Partial<SessionGoal> | null, isCurrent: () => boolean) => Promise<SessionGoal | null>;
  settleGoal: (settlement: Accounting & { sessionId: string; directory: string; goal: SessionGoal; status: 'budgetLimited'; statusReason: string; isCurrent: () => boolean }) => Promise<void>;
  armTimer: (sessionId: string, directory: string, ms: number) => void;
  tailId: (sessionId: string, directory: string) => Promise<string | undefined>;
  prompt: (sessionId: string, directory: string, text: string) => Promise<void>;
}

const failedAtOf = (info: AssistantInfo) => {
  const completedAt = Number(info.time.completed);
  const createdAt = Number(info.time.created);
  if (completedAt > 0) return completedAt;
  return createdAt > 0 ? createdAt : Date.now();
};

export const createUsageLimitWaits = (deps: UsageLimitDeps) => {
  const waitForReset = async (turn: UsageLimitTurn, resumeAt: number) => {
    const reason = `${LIMIT_WAIT_REASON} (until ${new Date(resumeAt).toISOString()})`;
    await deps.writeGoal(turn.sessionId, turn.directory, turn.goal.id, (current) => (
      current.status === 'active' && current.statusReason !== reason ? { statusReason: reason } : null
    ), turn.isCurrent);
    if (!turn.isCurrent()) return;
    console.log(`[session-goal] ${turn.sessionId} hit a usage limit; continuing at ${new Date(resumeAt).toISOString()}`);
    deps.armTimer(turn.sessionId, turn.directory, Math.min(resumeAt - Date.now(), MAX_TIMER_MS));
  };

  const resume = async (turn: UsageLimitTurn) => {
    const written = await deps.writeGoal(turn.sessionId, turn.directory, turn.goal.id, (current) => (
      current.status === 'active' && turn.isCurrent() ? { ...turn.accounting, statusReason: '' } : null
    ), turn.isCurrent);
    if (!written) return;
    if (await deps.tailId(turn.sessionId, turn.directory) !== turn.tailId || !turn.isCurrent()) {
      console.log('[session-goal] tail moved on, dropping limit continuation');
      return;
    }
    console.log(`[session-goal] usage limit reset, continuing ${turn.sessionId}`);
    const text = `${LIMIT_RESET_NOTICE}\n\n${buildContinuationPrompt({ ...written, objective: turn.objective })}`;
    await deps.prompt(turn.sessionId, turn.directory, text).catch((cause: unknown) => {
      console.warn(`[session-goal] limit continuation failed: ${cause instanceof Error ? cause.message : String(cause)}`);
      if (turn.isCurrent()) deps.armTimer(turn.sessionId, turn.directory, LIMIT_POLL_MS);
    });
  };

  const handle = async (turn: UsageLimitTurn) => {
    const limitError = readLimitError(turn.error);
    if (!limitError || !isUsageLimitError(limitError)) return false;
    const { goal } = turn;
    if (goal.tokenBudget !== null && turn.accounting.tokensUsed >= goal.tokenBudget) {
      await deps.settleGoal({ ...turn.accounting, sessionId: turn.sessionId, directory: turn.directory, goal, status: 'budgetLimited', statusReason: 'token budget reached', isCurrent: turn.isCurrent });
      return true;
    }
    const resumeAt = limitResumeAt(limitError, failedAtOf(turn.lastAssistantInfo));
    if (resumeAt > Date.now() && goal.statusReason !== 'resumed') await waitForReset(turn, resumeAt);
    else await resume(turn);
    return true;
  };

  return { handle };
};
