import { binding } from '../../native.js';
import type { createSessionRunWait as Factory } from '../../../contracts/lib/scheduled-tasks/session-run-wait.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';

const owners = binding<(shells: NonNullable<Awaited<ReturnType<ReturnType<typeof createSessionActivityProbe>['fetchRunningShells']>>>, since: number) => string[]>('mqSchedule.shells');
const activeGoal = binding<(metadata: Awaited<ReturnType<Parameters<typeof Factory>[0]['readSessionMetadata']>>) => boolean>('mqSchedule.activeGoal');
export const createSessionRunWait: typeof Factory = ({ readWorktreeIdentity, readSessionMetadata, cleanupPause }) => async ({ client, record, baseUrl, authHeaders, signal }) => {
  const { sessionID, worktreeDirectory, startedAt, directoryIdentity } = record;
  const probe = createSessionActivityProbe({ buildOpenCodeUrl: path => new URL(path, baseUrl).toString(), getOpenCodeAuthHeaders: () => authHeaders, signal });
  async function settled() {
    const active = await probe.fetchActiveSessionStatuses();
    if (!active) throw new Error('Cannot confirm session execution has settled');
    if (active[sessionID]) return false;
    const working = await probe.hasWorkingDescendants(sessionID, active);
    if (working === null) throw new Error('Cannot confirm subagent execution has settled');
    if (working || activeGoal(await readSessionMetadata(sessionID, { signal }))) return false;
    const shells = await probe.fetchRunningShells(worktreeDirectory);
    if (!shells) throw new Error('Cannot confirm background commands have settled');
    for (const owner of owners(shells, startedAt)) {
      if (owner === sessionID) return false;
      const related = await probe.hasWorkingDescendants(sessionID, { [owner]: { type: 'running' } });
      if (related === null) throw new Error('Cannot confirm background command ownership');
      if (related) return false;
    }
    return true;
  }
  for (;;) {
    signal.throwIfAborted();
    if (await readWorktreeIdentity(worktreeDirectory) !== directoryIdentity) return false;
    await client.experimental.session.wait({ sessionID }, { signal });
    if (await settled()) {
      signal.throwIfAborted();
      return await readWorktreeIdentity(worktreeDirectory) === directoryIdentity;
    }
    await cleanupPause(signal);
  }
};
