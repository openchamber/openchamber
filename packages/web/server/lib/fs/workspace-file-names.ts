
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import { readdir, stat } from 'node:fs/promises';
import nodePath from 'node:path';
import type { GitProcess, StartGit } from '../git-process/index.js';

interface WorkspaceFileNameIndexOptions {
  spawn: StartGit;
  resolveGitBinary: () => string | Promise<string>;
  ttlMs?: number;
  timeoutMs?: number;
  maxOutputBytes?: number;
  now?: () => number;
}

interface WorkspaceListing {
  order: number;
  loadedAt: number;
  pending: Promise<string[] | null> | null;
  paths: string[] | null;
}

const DEFAULT_TTL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const MAX_WORKSPACES = 8;
const MAX_MATCHES = 20;
const WALK_CONCURRENCY = 8;
const SKIPPED_WALK_FOLDERS = new Set(['.git', 'node_modules']);
const SKIPPED_WALK_ERRORS = new Set(['EACCES', 'EPERM', 'ENOENT', 'ENOTDIR']);

const isLiveFile = async (file: string): Promise<boolean> => {
  try {
    return (await stat(file)).isFile();
  } catch (error) {
    return !(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'));
  }
};

export const createWorkspaceFileNameIndex = ({
  spawn,
  resolveGitBinary,
  ttlMs = DEFAULT_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
  now = () => Date.now(),
}: WorkspaceFileNameIndexOptions) => {
  const workspaces = new Map<string, WorkspaceListing>();
  let listings = 0;

  const listFiles = (binary: string, directory: string) => new Promise<string | null>((resolve) => {
    let child: GitProcess;
    try {
      child = spawn(binary, gitArgsIn(directory, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']), {
        cwd: GIT_LAUNCH_DIRECTORY,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      resolve(null);
      return;
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, timeoutMs);
    child.stdout?.on('data', (data: Buffer) => {
      bytes += data.length;
      if (bytes > maxOutputBytes) {
        child.kill();
        finish(null);
        return;
      }
      chunks.push(data);
    });
    child.on('close', (code) => finish(code === 0 ? Buffer.concat(chunks).toString('utf8') : null));
    child.on('error', () => finish(null));
  });

  const buildPaths = (output: string | null) => (output === null ? null : output.split('\0').filter(Boolean));

  const load = (directory: string, startedAfter = 0) => {
    const existing = workspaces.get(directory);
    if (existing && existing.order > startedAfter) {
      if (existing.pending) return existing.pending;
      if (now() - existing.loadedAt < ttlMs) return Promise.resolve(existing.paths);
    }
    const listing: WorkspaceListing = { order: ++listings, loadedAt: 0, pending: null, paths: null };
    const pending = Promise.resolve().then(resolveGitBinary).then((binary) => listFiles(binary, directory), () => null).then((output) => {
      listing.paths = buildPaths(output);
      listing.loadedAt = now();
      listing.pending = null;
      return listing.paths;
    });
    workspaces.delete(directory);
    listing.pending = pending;
    workspaces.set(directory, listing);
    while (workspaces.size > MAX_WORKSPACES) {
      const oldest = workspaces.keys().next();
      if (oldest.done) break;
      workspaces.delete(oldest.value);
    }
    return pending;
  };

  const matching = (directory: string, name: string, paths: string[]) => {
    const suffix = `/${name}`;
    const matches = new Set(paths.filter((relative) => relative === name || relative.endsWith(suffix)));
    return Array.from(matches, (relative) => nodePath.join(directory, relative));
  };

  const find = async (directory: string, name: string) => {
    const paths = await load(directory);
    return paths && matching(directory, name, paths).slice(0, MAX_MATCHES);
  };

  const liveMatches = async (directory: string, name: string, paths: string[] | null) => {
    if (!paths) return null;
    const matches = matching(directory, name, paths);
    const live: string[] = [];
    for (let start = 0; start < matches.length && live.length < MAX_MATCHES; start += MAX_MATCHES) {
      const batch = matches.slice(start, start + MAX_MATCHES);
      const checks = await Promise.all(batch.map(isLiveFile));
      live.push(...batch.filter((_, index) => checks[index]));
    }
    return live.slice(0, MAX_MATCHES);
  };

  const walkForName = async (directory: string, name: string) => {
    const deadline = now() + timeoutMs;
    const stalled = new Promise<null>((resolve) => setTimeout(resolve, timeoutMs, null).unref());
    const fileName = nodePath.posix.basename(name);
    const named: string[] = [];
    const folders = [''];
    while (folders.length) {
      const batch = folders.splice(-WALK_CONCURRENCY);
      const listed = await Promise.race([stalled, Promise.all(batch.map((folder) => readdir(nodePath.join(directory, folder), { withFileTypes: true })
        .catch((error: NodeJS.ErrnoException) => (folder && SKIPPED_WALK_ERRORS.has(error.code || '') ? [] : null))))]);
      if (!listed || now() > deadline) return null;
      for (const [at, entries] of listed.entries()) {
        if (!entries) return null;
        for (const entry of entries) {
          const relative = batch[at] ? `${batch[at]}/${entry.name}` : entry.name;
          if (entry.isDirectory() && !SKIPPED_WALK_FOLDERS.has(entry.name)) folders.push(relative);
          else if (entry.isFile() && entry.name === fileName) named.push(relative);
        }
      }
    }
    return matching(directory, name, named).slice(0, MAX_MATCHES);
  };

  const findLive = async (directory: string, name: string) => {
    const latest = listings;
    const found = await liveMatches(directory, name, await load(directory));
    if (found?.length) return found;
    const listed = await liveMatches(directory, name, await load(directory, latest));
    return listed?.length ? listed : walkForName(directory, name);
  };

  return { find, findLive };
};
