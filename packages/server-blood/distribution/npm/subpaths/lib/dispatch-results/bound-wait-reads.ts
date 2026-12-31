import { stat } from 'node:fs/promises';
import { createShellReader } from '../opencode/shell-state.js';
import type { createBoundWaitReads as Create } from '../../../contracts/lib/dispatch-results/bound-wait-reads.js';

export async function shellOutputTime(file: string) {
  const info = await stat(file).catch(() => null);
  if (info?.isFile() && info.size > 0 && info.mtimeMs >= 0) return Math.floor(info.mtimeMs);
  return undefined;
}
export const createBoundWaitReads: typeof Create = deps => {
  const { fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, activityProbe, readOwnWork, entries, sharesFilesystem } = deps;
  const lookup = createShellReader({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs });
  const readShell: ReturnType<typeof Create>['readShell'] = async (id, directory) => {
    const state = await lookup(id, directory);
    if (!state || state === 'gone') return state;
    return { ...state, lastOutputAt: sharesFilesystem() ? await shellOutputTime(state.file) : undefined };
  };
  return {
    readShell,
    async readWork(session, directory) {
      const current = await activityProbe.fetchActiveSessionStatuses();
      if (!current) return null;
      const work = await readOwnWork(session, new Set(Object.keys(current)));
      if (!work) return null;
      return Promise.all(work.items.map(async item => {
        if (item.kind !== 'shell' || !directory) return item;
        const state = await readShell(item.id, directory);
        if (!state || state === 'gone') return { ...item, directory };
        return { ...item, file: state.file, directory, lastOutputAt: state.lastOutputAt };
      }));
    },
    boundWait(session) {
      for (const entry of entries()) if (entry.follow && entry.sessionId === session && entry.waiting?.on) return entry.waiting.on;
      return null;
    },
  };
};
