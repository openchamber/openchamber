
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from '../git/git-launch.js';
import nodePath from 'node:path';
import type { GitProcess, StartGit } from '../git-process/index.js';

interface WorkspaceFileNameIndexOptions {
  spawn: StartGit;
  resolveGitBinary: () => string;
  ttlMs?: number;
  timeoutMs?: number;
  maxOutputBytes?: number;
  now?: () => number;
}

interface WorkspaceListing {
  loadedAt: number;
  pending: Promise<string[] | null> | null;
  paths: string[] | null;
}

const DEFAULT_TTL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const MAX_WORKSPACES = 8;
const MAX_MATCHES = 20;

export const createWorkspaceFileNameIndex = ({
  spawn,
  resolveGitBinary,
  ttlMs = DEFAULT_TTL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
  now = () => Date.now(),
}: WorkspaceFileNameIndexOptions) => {
  const workspaces = new Map<string, WorkspaceListing>();

  const listFiles = (directory: string) => new Promise<string | null>((resolve) => {
    let child: GitProcess;
    try {
      child = spawn(resolveGitBinary(), gitArgsIn(directory, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']), {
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

  const load = (directory: string) => {
    const existing = workspaces.get(directory);
    if (existing?.pending) return existing.pending;
    if (existing && now() - existing.loadedAt < ttlMs) return Promise.resolve(existing.paths);
    const pending = listFiles(directory).then((output) => {
      const paths = buildPaths(output);
      workspaces.set(directory, { loadedAt: now(), pending: null, paths });
      return paths;
    });
    workspaces.delete(directory);
    workspaces.set(directory, { loadedAt: 0, pending, paths: null });
    while (workspaces.size > MAX_WORKSPACES) {
      const oldest = workspaces.keys().next();
      if (oldest.done) break;
      workspaces.delete(oldest.value);
    }
    return pending;
  };

  const find = async (directory: string, name: string) => {
    const paths = await load(directory);
    const suffix = `/${name}`;
    const matches = new Set<string>();
    for (const relative of paths ?? []) {
      if (relative !== name && !relative.endsWith(suffix)) continue;
      matches.add(relative);
      if (matches.size === MAX_MATCHES) break;
    }
    return Array.from(matches, (relative) => nodePath.join(directory, relative));
  };

  return { find };
};
