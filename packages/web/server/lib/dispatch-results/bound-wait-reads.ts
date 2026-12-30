import { stat } from 'node:fs/promises';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import { createShellReader } from '../opencode/shell-state.js';
import type { RunningWorkItem, WatchedItem } from './bound-wait.js';
import type { OwnWork } from './own-work.js';
import type { DispatchEntry } from './runtime.js';

interface BoundWaitReadsOptions {
  fetchImpl: typeof fetch;
  buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  timeoutMs: number;
  sharesFilesystem: () => boolean;
  activityProbe: Pick<SessionActivityProbe, 'fetchActiveSessionStatuses'>;
  readOwnWork: (sessionId: string, active: ReadonlySet<string>) => Promise<OwnWork | null>;
  entries: () => Iterable<DispatchEntry>;
}

export const shellOutputTime = async (file: string) => {
  const output = await stat(file).catch(() => null);
  return output?.isFile() && output.size > 0 && output.mtimeMs >= 0 ? Math.floor(output.mtimeMs) : undefined;
};

export const createBoundWaitReads = ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, activityProbe, readOwnWork, entries, sharesFilesystem }: BoundWaitReadsOptions) => {
  const lookup = createShellReader({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs });
  const readShell = async (id: string, directory: string) => {
    const shell = await lookup(id, directory);
    if (!shell || shell === 'gone') return shell;
    const lastOutputAt = sharesFilesystem() ? await shellOutputTime(shell.file) : undefined;
    return { ...shell, lastOutputAt };
  };

  const readWork = async (sessionId: string, directory: string): Promise<RunningWorkItem[] | null> => {
    const statuses = await activityProbe.fetchActiveSessionStatuses();
    if (!statuses) return null;
    const work = await readOwnWork(sessionId, new Set(Object.keys(statuses)));
    if (!work) return null;
    return Promise.all(work.items.map(async (item): Promise<RunningWorkItem> => {
      if (item.kind !== 'shell' || !directory) return item;
      const shell = await readShell(item.id, directory);
      return shell && shell !== 'gone' ? { ...item, file: shell.file, directory, lastOutputAt: shell.lastOutputAt } : { ...item, directory };
    }));
  };

  const boundWait = (sessionId: string): WatchedItem[] | null => {
    for (const entry of entries()) {
      if (entry.follow && entry.sessionId === sessionId && entry.waiting?.on) return entry.waiting.on;
    }
    return null;
  };

  return { readShell, readWork, boundWait };
};
