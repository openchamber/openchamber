import { normalizePath } from '@/lib/pathNormalization';
import { nodeIdOfLocation } from './location';

type SessionPlace = { directory?: string | null; projectID?: string | null };

const enclosingRoot = (roots: readonly string[], directory: string): string | null => {
  let found: string | null = null;
  for (const root of roots) {
    if (directory !== root && !directory.startsWith(`${root}/`)) continue;
    if (!found || root.length > found.length) found = root;
  }
  return found;
};

const NO_WORKTREES: ReadonlyMap<string, string> = new Map();

export const machineWorktreeCheckouts = (projects: Iterable<{ directory: string; worktrees?: readonly string[] }>): Map<string, string> => {
  const checkouts = new Map<string, string>();
  for (const project of projects) {
    const checkout = normalizePath(project.directory);
    if (!checkout) continue;
    for (const worktree of project.worktrees ?? []) {
      const key = normalizePath(worktree);
      if (key && key !== checkout) checkouts.set(key, checkout);
    }
  }
  return checkouts;
};

export const createMachineProjectResolver = (
  rootsByNode: ReadonlyMap<string, readonly string[]>,
  sessions: Iterable<SessionPlace>,
  worktreeCheckouts: ReadonlyMap<string, string> = NO_WORKTREES,
): ((session: SessionPlace) => string | null) => {
  const rootsOf = (directory: string | null): readonly string[] => {
    const nodeId = nodeIdOfLocation(directory);
    return nodeId ? rootsByNode.get(nodeId) ?? [] : [];
  };
  const worktreeRoots = [...worktreeCheckouts.keys()];
  const checkoutOfWorktree = (directory: string): string | null => {
    const worktree = enclosingRoot(worktreeRoots, directory);
    const checkout = worktree ? worktreeCheckouts.get(worktree) ?? null : null;
    return checkout && rootsOf(directory).includes(checkout) ? checkout : null;
  };
  const candidates = new Map<string, Set<string>>();
  for (const session of sessions) {
    const directory = normalizePath(session.directory);
    const root = directory && session.projectID ? enclosingRoot(rootsOf(directory), directory) : null;
    if (!directory || !root || !session.projectID) continue;
    const key = `${nodeIdOfLocation(directory)}\n${session.projectID}`;
    const roots = candidates.get(key) ?? new Set<string>();
    roots.add(root);
    candidates.set(key, roots);
  }
  return (session) => {
    const directory = normalizePath(session.directory);
    if (!directory) return null;
    const enclosing = enclosingRoot(rootsOf(directory), directory) ?? checkoutOfWorktree(directory);
    if (enclosing || !session.projectID) return enclosing;
    const roots = candidates.get(`${nodeIdOfLocation(directory)}\n${session.projectID}`);
    return roots?.size === 1 ? [...roots][0] ?? null : null;
  };
};

export const machineRootsByNode = (directories: Iterable<string>): Map<string, string[]> => {
  const byNode = new Map<string, string[]>();
  for (const value of directories) {
    const directory = normalizePath(value);
    const nodeId = nodeIdOfLocation(directory);
    if (!directory || !nodeId) continue;
    byNode.set(nodeId, [...(byNode.get(nodeId) ?? []), directory]);
  }
  return byNode;
};
