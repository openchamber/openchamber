import { z } from 'zod';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import type { JsonValue } from '../shared/json-values.js';
import type { RunningWorkItem, WatchedItem } from './bound-wait.js';
import type { OwnWork } from './own-work.js';
import type { DispatchEntry } from './runtime.js';

interface BoundWaitReadsOptions {
  fetchImpl: typeof fetch;
  buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  timeoutMs: number;
  activityProbe: Pick<SessionActivityProbe, 'fetchActiveSessionStatuses'>;
  readOwnWork: (sessionId: string, active: ReadonlySet<string>) => Promise<OwnWork | null>;
  entries: () => Iterable<DispatchEntry>;
}

const shellSchema = z.object({ status: z.string(), file: z.string().min(1), exit: z.number().optional() });
const shellMissingSchema = z.object({ _tag: z.literal('ShellNotFoundError') });

export const createBoundWaitReads = ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, activityProbe, readOwnWork, entries }: BoundWaitReadsOptions) => {
  const readShell = async (shellId: string, directory: string): Promise<z.infer<typeof shellSchema> | 'gone' | null> => {
    const response = await fetchImpl(buildOpenCodeUrl(`/api/shell/${encodeURIComponent(shellId)}`, ''), {
      headers: { Accept: 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders() },
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null);
    if (!response) return null;
    const body: JsonValue = await response.json().catch(() => null);
    if (response.status === 404 && shellMissingSchema.safeParse(body).success) return 'gone';
    if (!response.ok) return null;
    return shellSchema.safeParse(unwrapOpenCodeResponse(body)).data ?? null;
  };

  const readWork = async (sessionId: string, directory: string): Promise<RunningWorkItem[] | null> => {
    const statuses = await activityProbe.fetchActiveSessionStatuses();
    if (!statuses) return null;
    const work = await readOwnWork(sessionId, new Set(Object.keys(statuses)));
    if (!work) return null;
    return Promise.all(work.items.map(async (item): Promise<RunningWorkItem> => {
      if (item.kind !== 'shell' || !directory) return item;
      const shell = await readShell(item.id, directory);
      return shell && shell !== 'gone' ? { ...item, file: shell.file, directory } : { ...item, directory };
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
