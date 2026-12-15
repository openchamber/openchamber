import React from 'react';
import { create } from 'zustand';
import { z } from 'zod';

import { parseFilesystemErrorReason } from '@/lib/api/files-errors';
import { normalizePath } from '@/lib/pathNormalization';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { locationOf, upstreamKeyOf } from './location';

type FolderPresence = 'available' | 'missing' | 'unknown';

const statsSchema = z.object({
  results: z.array(z.object({ path: z.string(), isDirectory: z.boolean().optional(), reason: z.string().optional() })),
});

const BATCH_MAX_PATHS = 200;
const RECHECK_AFTER_MS = 60_000;

type FolderPresenceState = {
  runtimeKey: string;
  missing: ReadonlySet<string>;
  checkedAt: ReadonlyMap<string, number>;
};

export const useFolderPresenceStore = create<FolderPresenceState>(() => ({
  runtimeKey: getRuntimeKey(),
  missing: new Set(),
  checkedAt: new Map(),
}));

const inFlight = new Set<string>();

const presenceOf = (entry: z.infer<typeof statsSchema>['results'][number] | undefined): FolderPresence => {
  if (!entry) return 'unknown';
  if (entry.isDirectory) return 'available';
  const reason = parseFilesystemErrorReason(entry.reason);
  return reason === 'not-found' || reason === 'not-directory' ? 'missing' : 'unknown';
};

const statChunk = async (chunk: readonly string[]): Promise<FolderPresence[]> => {
  const remote = locationOf(chunk[0]).kind !== 'local';
  try {
    const response = await runtimeFetch('/api/fs/directory-stats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: chunk }),
      directory: remote ? chunk[0] : null,
    });
    if (!response.ok) return chunk.map(() => 'unknown');
    const results = statsSchema.safeParse(await response.json().catch(() => null)).data?.results ?? [];
    return chunk.map((_, index) => presenceOf(results[index]));
  } catch {
    return chunk.map(() => 'unknown');
  }
};

const record = (runtimeKey: string, answers: ReadonlyMap<string, FolderPresence>): void => {
  useFolderPresenceStore.setState((state) => {
    if (state.runtimeKey !== runtimeKey) return state;
    const missing = new Set(state.missing);
    const checkedAt = new Map(state.checkedAt);
    let changed = false;
    for (const [directory, presence] of answers) {
      if (presence === 'unknown') continue;
      checkedAt.set(directory, Date.now());
      if (presence === 'missing' ? !missing.has(directory) : missing.has(directory)) changed = true;
      if (presence === 'missing') missing.add(directory);
      else missing.delete(directory);
    }
    return changed ? { missing, checkedAt } : { checkedAt };
  });
};

export const checkFolders = async (directories: Iterable<string>, force = false): Promise<void> => {
  const runtimeKey = getRuntimeKey();
  if (useFolderPresenceStore.getState().runtimeKey !== runtimeKey) {
    useFolderPresenceStore.setState({ runtimeKey, missing: new Set(), checkedAt: new Map() });
  }
  const { checkedAt } = useFolderPresenceStore.getState();
  const byUpstream = new Map<string, string[]>();
  for (const raw of directories) {
    const directory = normalizePath(raw);
    if (!directory || inFlight.has(directory) || locationOf(directory).kind === 'space') continue;
    if (!force && Date.now() - (checkedAt.get(directory) ?? -Infinity) < RECHECK_AFTER_MS) continue;
    const key = upstreamKeyOf(directory);
    byUpstream.set(key, [...(byUpstream.get(key) ?? []), directory]);
  }
  const chunks = [...byUpstream.values()].flatMap((paths) => {
    const out: string[][] = [];
    for (let index = 0; index < paths.length; index += BATCH_MAX_PATHS) out.push(paths.slice(index, index + BATCH_MAX_PATHS));
    return out;
  });
  await Promise.all(chunks.map(async (chunk) => {
    chunk.forEach((directory) => inFlight.add(directory));
    try {
      const answers = await statChunk(chunk);
      record(runtimeKey, new Map(chunk.map((directory, index) => [directory, answers[index] ?? 'unknown'])));
    } finally {
      chunk.forEach((directory) => inFlight.delete(directory));
    }
  }));
};

export const probeFolder = async (directory: string): Promise<FolderPresence> => {
  const key = normalizePath(directory);
  if (!key) return 'unknown';
  await checkFolders([key], true);
  const state = useFolderPresenceStore.getState();
  if (state.missing.has(key)) return 'missing';
  return state.checkedAt.has(key) ? 'available' : 'unknown';
};

export const useFolderGone = (directory: string | null | undefined): boolean => {
  const key = normalizePath(directory ?? null);
  return useFolderPresenceStore((state) => Boolean(key && state.missing.has(key)));
};

export const useCheckedFolders = (directories: readonly string[], recheckOn?: unknown): void => {
  React.useEffect(() => {
    if (directories.length === 0) return;
    const check = () => { void checkFolders(directories); };
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [directories, recheckOn]);
};

export const useWatchedFolderGone = (directory: string | null | undefined): boolean => {
  const key = normalizePath(directory ?? null);
  React.useEffect(() => {
    if (!key) return;
    const check = () => { void checkFolders([key], true); };
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [key]);
  return useFolderGone(key);
};
