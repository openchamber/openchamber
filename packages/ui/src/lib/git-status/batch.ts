import { z } from 'zod';
import type { GitStatus } from '../api/types';
import { runtimeFetch } from '../runtime-fetch';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '../runtime-switch';
import { upstreamKeyOf } from '../locations/location';
import { GIT_REPOSITORY_UNREADABLE, GitRepositoryUnreadableError } from '../gitRepositoryUnreadable';
import { indexWriteReconciliation } from './mutation';

const lineStats = z.record(z.string(), z.object({ insertions: z.number(), deletions: z.number() }));
const statusSchema = z.object({
  current: z.string(), tracking: z.string().nullable(), ahead: z.number(), behind: z.number(),
  files: z.array(z.object({ path: z.string(), index: z.string(), working_dir: z.string(), previousPath: z.string().optional() })),
  isClean: z.boolean(), unborn: z.boolean().optional(), headCommit: z.string().nullable().optional(), aheadBase: z.string().nullable().optional(),
  upstreamComparison: z.object({ remote: z.string(), branch: z.string(), ahead: z.number(), behind: z.number() }).nullable().optional(),
  diffStats: z.object({ staged: lineStats, working: lineStats }).optional(),
  mergeInProgress: z.object({ head: z.string(), message: z.string() }).nullable().optional(),
  rebaseInProgress: z.object({ headName: z.string(), onto: z.string() }).nullable().optional(),
  attentionReason: z.enum(['merge', 'rebase', 'cherry-pick', 'revert', 'bisect']).nullable().optional(),
});
export const parseGitStatus = (body: unknown): GitStatus => statusSchema.parse(body);
const entrySchema = z.union([
  z.object({ directory: z.string(), status: statusSchema, isGitRepository: z.boolean() }),
  z.object({ directory: z.string(), error: z.string(), code: z.string().nullable().optional() }),
]);
type Read = {
  directory: string;
  mode?: 'light';
  runtime: string;
  single: (signal: AbortSignal, afterIndexWrites: boolean) => Promise<GitStatus>;
  reconciled?: () => void;
  resolve: (result: { status: GitStatus; isGitRepository?: boolean }) => void;
  reject: (error: Error) => void;
};
let pending: Read[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const active = new Set<AbortController>();
const withoutBatchRoute = new Set<string>();
const serverKey = (read: Read) => `${read.runtime}\0${upstreamKeyOf(read.directory)}`;

const lacksBatchRoute = (response: Response) =>
  response.status === 404 || response.status === 405
  || (response.ok && (response.headers.get('content-type') ?? '').includes('text/html'));

subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
  if (runtimeKey === previousRuntimeKey) return;
  for (const controller of active) controller.abort();
  for (const read of pending) read.reject(new Error('Git status runtime changed'));
  pending = [];
});

const parseEntry = (line: string) => {
  if (!line.trim()) return null;
  try {
    const parsed = entrySchema.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export async function* readStatusEntries(response: Response) {
  if (!response.ok || !response.body) throw new Error(`Git status batch failed (${response.status})`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        const entry = parseEntry(line);
        if (entry) yield entry;
      }
      if (done) break;
    }
    const last = parseEntry(buffer);
    if (last) yield last;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function flush() {
  timer = null;
  if (active.size >= 2 || pending.length === 0) return;

  const first = pending[0];
  const upstream = upstreamKeyOf(first.directory);
  const limit = first.reconciled || withoutBatchRoute.has(serverKey(first)) ? 1 : 200;
  const directories = new Set<string>();
  const batch = pending.filter((read) => {
    if (read !== first && read.reconciled) return false;
    if (directories.size === limit || directories.has(read.directory) || read.runtime !== first.runtime || read.mode !== first.mode || upstreamKeyOf(read.directory) !== upstream) return false;
    directories.add(read.directory);
    return true;
  });
  const selected = new Set(batch);
  pending = pending.filter((read) => !selected.has(read));

  const controller = new AbortController();
  active.add(controller);
  if (pending.length && active.size < 2) timer = setTimeout(() => { void flush(); }, 0);
  const unsettled = new Set(batch);
  try {
    if (first.runtime !== getRuntimeKey()) throw new Error('Git status runtime changed');
    if (batch.length === 1) {
      const status = await first.single(controller.signal, Boolean(first.reconciled));
      if (controller.signal.aborted) throw new Error('Git status runtime changed');
      first.reconciled?.();
      first.resolve({ status });
      unsettled.delete(first);
    } else {
      const response = await runtimeFetch('/api/git/status/batch', {
        method: 'POST', query: { directory: first.directory }, signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directories: [...directories], mode: first.mode }),
      });
      if (lacksBatchRoute(response)) {
        await response.body?.cancel().catch(() => undefined);
        if (controller.signal.aborted) throw new Error('Git status runtime changed');
        withoutBatchRoute.add(serverKey(first));
        pending = [...unsettled, ...pending];
        unsettled.clear();
        return;
      }
      for await (const entry of readStatusEntries(response)) {
        if (controller.signal.aborted) throw new Error('Git status runtime changed');
        for (const read of unsettled) {
          if (read.directory !== entry.directory) continue;
          unsettled.delete(read);
          if ('status' in entry) read.resolve(entry);
          else read.reject(entry.code === GIT_REPOSITORY_UNREADABLE ? new GitRepositoryUnreadableError(entry.error) : new Error(entry.error));
        }
      }
      if (unsettled.size) throw new Error('Git status stream ended before every directory answered');
    }
  } catch (error) {
    for (const read of unsettled) read.reject(error instanceof Error ? error : new Error('Git status batch failed'));
  } finally {
    active.delete(controller);
    if (pending.length && timer === null) timer = setTimeout(() => { void flush(); }, 0);
  }
}

export function readGitStatus(directory: string, mode: 'light' | undefined, single: Read['single']): Promise<{ status: GitStatus; isGitRepository?: boolean }> {
  return new Promise((resolve, reject) => {
    const runtime = getRuntimeKey();
    pending.push({ directory, mode, runtime, single, reconciled: indexWriteReconciliation(runtime, directory), resolve, reject });
    if (active.size < 2 && timer === null) timer = setTimeout(() => { void flush(); }, 0);
  });
}
