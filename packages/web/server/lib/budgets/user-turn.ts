import { z } from 'zod';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { isGoalContinuation } from '../session-goal/continuation.js';
import { isFromUser } from '../session-lead/publish-reminder.js';

const PAGE = 50;
const TIMEOUT_MS = 10_000;

const wake = z.object({ metadata: z.union([
  z.object({ jobID: z.string() }).transform(({ jobID }) => jobID),
  z.object({ childID: z.string() }).transform(({ childID }) => childID),
  z.object({ sessionID: z.string() }).transform(({ sessionID }) => sessionID),
]) });

export const readUserTurn = async (client: Pick<SessionClient, 'message'>, sessionID: string, work?: string) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let sought = work;
  let isPrompted = false;
  let wokenBy: string | undefined;
  let cursor: string | undefined;
  do {
    const page = await client.message.list({ sessionID, limit: PAGE, ...(cursor ? { cursor } : { order: 'desc' as const }) }, { signal });
    for (const message of page.data) {
      if (sought) {
        if (message.type === 'assistant' && JSON.stringify(message).includes(sought)) sought = undefined;
        continue;
      }
      if (isFromUser(message) && !isGoalContinuation(message)) return true;
      if (message.type === 'idle') {
        if (isPrompted) return false;
        sought = wokenBy;
        wokenBy = undefined;
      }
      if (message.type === 'user') isPrompted = true;
      if (message.type === 'synthetic') wokenBy = wake.safeParse(message).data?.metadata ?? wokenBy;
    }
    cursor = page.data.length ? page.cursor.next ?? undefined : undefined;
  } while (cursor);
  return false;
};
