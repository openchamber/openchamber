import { OpenCode } from '@opencode/client';
import path from 'node:path';

export const worktreeLocations = (root: string, directories: string[], platform = process.platform) => {
  const windows = platform === 'win32';
  const normalize = (directory: string) => windows ? path.win32.normalize(directory) : directory;
  const key = (directory: string) => windows ? directory.toLowerCase() : directory;
  const target = key(normalize(root)).replace(windows ? /\\+$/ : /\/+$/, '');
  const prefix = target + (windows ? '\\' : '/');
  const locations = new Map([[normalize(root), root]]);
  for (const directory of directories) {
    const normalized = normalize(directory);
    const candidate = key(normalized);
    if (candidate === target || candidate.startsWith(prefix)) locations.set(normalized, directory);
  }
  return [...locations.values()];
};

export async function releaseWorktreeLocations(root: string, baseUrl: string, headers: Record<string, string>) {
  const client = OpenCode.make({
    baseUrl: baseUrl.replace(/\/+$/, ''),
    headers,
    fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5_000) }),
  });
  const errors: unknown[] = [];
  const directories = await client.debug.location.list().then(
    (locations) => locations.map((location) => location.directory),
    (error) => {
      errors.push(error);
      return [];
    },
  );
  const evictions = await Promise.allSettled(worktreeLocations(root, directories).map((directory) => (
    client.debug.location.evict({ location: { directory } })
  )));
  for (const eviction of evictions) {
    if (eviction.status === 'rejected') errors.push(eviction.reason);
  }
  if (errors.length > 0) throw errors[0];
}
