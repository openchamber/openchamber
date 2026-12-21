import { isRecord, isString } from '../shared/object-guards.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';

const RECOVERY_SESSION_LIMIT = 50;
const RECOVERY_RETRY_MS = 1_000;
const RECOVERY_MAX_RETRIES = 6;

const isJsonArray = (value: JsonValue | undefined): value is JsonValue[] => Array.isArray(value);
const jsonFields = (value: JsonValue | undefined): JsonObject | undefined => (isRecord(value) ? value : undefined);
const isCallable = (value: unknown): value is CallableFunction => typeof value === 'function';

export interface GoalRecoveryOptions {
  fetchSessions: (query: Record<string, string>, signal: AbortSignal) => Promise<JsonValue | undefined>;
  canRun: () => boolean;
  isTracked: (sessionId: string) => boolean;
  isActiveGoal: (session: JsonObject | undefined) => boolean;
  arm: (sessionId: string, directory: string) => void;
  warn: (message: string, cause: unknown) => void;
}

export const createGoalRecovery = ({
  fetchSessions,
  canRun,
  isTracked,
  isActiveGoal,
  arm,
  warn,
}: GoalRecoveryOptions) => {
  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    controller?.abort();
    controller = null;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const runAttempt = async (signal: AbortSignal, attempt: number): Promise<void> => {
    if (signal.aborted || !canRun()) return;
    let sessions: JsonValue[];
    try {
      const page = await fetchSessions(
        { parentID: 'null', archived: 'false', order: 'desc', limit: String(RECOVERY_SESSION_LIMIT) },
        signal,
      );
      const data = isJsonArray(page) ? page : jsonFields(page)?.data;
      if (!isJsonArray(data)) throw new Error('Unexpected session list payload');
      sessions = data;
    } catch (cause: unknown) {
      if (signal.aborted || !canRun()) return;
      warn('[session-goal] recovery: session list failed:', cause);
      if (attempt >= RECOVERY_MAX_RETRIES) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void runAttempt(signal, attempt + 1);
      }, RECOVERY_RETRY_MS * 2 ** attempt);
      if (isCallable(retryTimer?.unref)) retryTimer.unref();
      return;
    }

    for (const record of sessions) {
      if (signal.aborted || !canRun()) return;
      const session = jsonFields(record);
      const sessionId = isString(session?.id) ? session.id : '';
      if (!sessionId || isTracked(sessionId)) continue;
      if (!isActiveGoal(session)) continue;
      const location = jsonFields(session?.location);
      const directory = isString(location?.directory) ? location.directory : '';
      arm(sessionId, directory);
    }
  };

  const recover = async () => {
    cancel();
    if (!canRun()) return;
    const nextController = new AbortController();
    controller = nextController;
    await runAttempt(nextController.signal, 0);
  };

  return { recover, cancel };
};
