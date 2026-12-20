import { createSessionActivityProbe } from '../opencode/session-activity.js';
import type { OpenCode } from '@opencode/client';
import type { ScheduledWorktreeCleanup } from '../projects/contracts.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';

const hasGoal = (value: unknown): value is { goal?: unknown } => value !== null && value !== undefined;
const hasStatus = (value: unknown): value is { status?: unknown } => value !== null && value !== undefined;

export const createSessionRunWait = ({ readWorktreeIdentity, readSessionMetadata, cleanupPause }: {
  readWorktreeIdentity: (directory: string) => Promise<string | null>;
  readSessionMetadata: (sessionID: string, options: { signal: AbortSignal }) => Promise<SessionMetadata | null | undefined>;
  cleanupPause: (signal: AbortSignal) => Promise<void>;
}) => {
  const waitForSessionRun = async ({ client, record, baseUrl, authHeaders, signal }: {
    client: ReturnType<typeof OpenCode.make>; record: ScheduledWorktreeCleanup; baseUrl: string;
    authHeaders: Record<string, string>; signal: AbortSignal;
  }) => {
    const { sessionID, worktreeDirectory, startedAt } = record;
    const activityProbe = createSessionActivityProbe({
      buildOpenCodeUrl: (pathname) => new URL(pathname, baseUrl).toString(),
      getOpenCodeAuthHeaders: () => authHeaders,
      signal,
    });
    for (;;) {
      signal.throwIfAborted();
      if (await readWorktreeIdentity(worktreeDirectory) !== record.directoryIdentity) return false;
      await client.experimental.session.wait({ sessionID }, { signal });
      const statuses = await activityProbe.fetchActiveSessionStatuses();
      if (!statuses) throw new Error('Cannot confirm session execution has settled');
      if (!statuses[sessionID]) {
        const descendantsWorking = await activityProbe.hasWorkingDescendants(sessionID, statuses);
        if (descendantsWorking === null) throw new Error('Cannot confirm subagent execution has settled');
        if (!descendantsWorking) {
          const metadata = await readSessionMetadata(sessionID, { signal });
          const openchamber = metadata?.openchamber;
          const goal = hasGoal(openchamber) ? openchamber.goal : undefined;
          if (!hasStatus(goal) || goal.status !== 'active') {
            const shells = await activityProbe.fetchRunningShells(worktreeDirectory);
            if (!shells) throw new Error('Cannot confirm background commands have settled');
            let shellsWorking = false;
            const owners = new Set(shells.filter((shell) => shell.startedAt >= startedAt).map((shell) => shell.sessionID));
            for (const owner of owners) {
              if (owner === sessionID) { shellsWorking = true; break; }
              const descendant = await activityProbe.hasWorkingDescendants(sessionID, { [owner]: { type: 'running' } });
              if (descendant === null) throw new Error('Cannot confirm background command ownership');
              if (descendant) { shellsWorking = true; break; }
            }
            if (!shellsWorking) {
              signal.throwIfAborted();
              return await readWorktreeIdentity(worktreeDirectory) === record.directoryIdentity;
            }
          }
        }
      }
      await cleanupPause(signal);
    }
  };
  return waitForSessionRun;
};
