import { normalizePath } from '@/lib/pathNormalization';
import { nodeIdOfLocation } from './directoryKey';

type SessionPlace = { directory?: string | null; projectID?: string | null };

const enclosingRoot = (roots: readonly string[], directory: string): string | null => {
  let found: string | null = null;
  for (const root of roots) {
    if (directory !== root && !directory.startsWith(`${root}/`)) continue;
    if (!found || root.length > found.length) found = root;
  }
  return found;
};

type WorktreeClaimant = { directory: string; worktrees?: readonly string[]; chosenWorktrees?: readonly string[] };

type MachineWorktreeIndex = {
  rootOf: (directory: string) => string | null;
  checkoutOf: (directory: string) => string | null;
};

const only = (values: ReadonlySet<string> | undefined): string | null => (values?.size === 1 ? [...values][0] ?? null : null);

export const createMachineWorktreeIndex = (projects: Iterable<WorktreeClaimant>): MachineWorktreeIndex => {
  const chosen = new Map<string, Set<string>>();
  const listed = new Map<string, Set<string>>();
  const claim = (into: Map<string, Set<string>>, worktree: string, checkout: string) => {
    const key = normalizePath(worktree);
    if (!key || key === checkout) return;
    into.set(key, (into.get(key) ?? new Set<string>()).add(checkout));
  };
  for (const project of projects) {
    const checkout = normalizePath(project.directory);
    if (!checkout) continue;
    for (const worktree of project.chosenWorktrees ?? []) claim(chosen, worktree, checkout);
    for (const worktree of project.worktrees ?? []) claim(listed, worktree, checkout);
  }
  const roots = [...new Set([...chosen.keys(), ...listed.keys()])];
  const rootOf = (directory: string) => enclosingRoot(roots, directory);
  return {
    rootOf,
    checkoutOf: (directory) => {
      const root = rootOf(directory);
      return root ? only(chosen.get(root)) ?? only(listed.get(root)) : null;
    },
  };
};

const NO_WORKTREES = createMachineWorktreeIndex([]);

export const createMachineProjectResolver = (
  rootsByNode: ReadonlyMap<string, readonly string[]>,
  sessions: Iterable<SessionPlace>,
  worktrees: MachineWorktreeIndex = NO_WORKTREES,
): ((session: SessionPlace) => string | null) => {
  const rootsOf = (directory: string | null): readonly string[] => {
    const nodeId = nodeIdOfLocation(directory);
    return nodeId ? rootsByNode.get(nodeId) ?? [] : [];
  };
  const checkoutOfWorktree = (directory: string): string | null => {
    const checkout = worktrees.checkoutOf(directory);
    return checkout && rootsOf(directory).includes(checkout) ? checkout : null;
  };
  const candidates = new Map<string, Set<string>>();
  for (const session of sessions) {
    const directory = normalizePath(session.directory);
    const root = directory && session.projectID ? enclosingRoot(rootsOf(directory), directory) ?? checkoutOfWorktree(directory) : null;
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
