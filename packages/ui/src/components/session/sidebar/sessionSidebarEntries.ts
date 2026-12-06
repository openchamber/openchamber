import type { MultiRunIndex, MultiRunSummary } from '@/lib/multirun/runs';
import type { SessionGroup, SessionNode } from './types';

export type RunEntry = { run: MultiRunSummary; lanes: SessionNode[] };
export type SidebarEntry = SessionNode | RunEntry;

export const isRunEntry = (entry: SidebarEntry): entry is RunEntry => 'run' in entry;

export type WorktreeInFolder = { group: SessionGroup; groupKey: string };
type WorktreeEntry = { listedWorktree: WorktreeInFolder };
export type ListedEntry = SidebarEntry | WorktreeEntry;
export const isWorktreeEntry = (entry: ListedEntry): entry is WorktreeEntry => 'listedWorktree' in entry;

export const collapseRunEntries = (nodes: readonly SessionNode[], runIndex: MultiRunIndex, archived: boolean): SidebarEntry[] => {
  if (archived || runIndex.runKeyBySessionId.size === 0) return [...nodes];
  const entries: SidebarEntry[] = [];
  const byRun = new Map<string, RunEntry>();
  for (const node of nodes) {
    const runKey = runIndex.runKeyBySessionId.get(node.session.id);
    const run = runKey ? runIndex.runs.get(runKey) : undefined;
    if (!run) {
      entries.push(node);
      continue;
    }
    const existing = byRun.get(run.key);
    if (existing) {
      existing.lanes.push(node);
      continue;
    }
    const entry: RunEntry = { run, lanes: [node] };
    byRun.set(run.key, entry);
    entries.push(entry);
  }
  for (const entry of byRun.values()) {
    const order = new Map(entry.run.memberIds.map((id, index) => [id, index]));
    entry.lanes.sort((left, right) => (order.get(left.session.id) ?? 0) - (order.get(right.session.id) ?? 0));
  }
  return entries;
};

export const mergeWorktreeEntries = (
  entries: readonly SidebarEntry[],
  worktrees: readonly WorktreeInFolder[],
  sessionOrderIndex: ReadonlyMap<string, number>,
  archiveAnchors: ReadonlyMap<string, number>,
  liveSpaceIds: ReadonlySet<string>,
): ListedEntry[] => {
  if (worktrees.length === 0) return [...entries];
  const rankOfNode = (node: SessionNode): number => sessionOrderIndex.get(node.session.id) ?? Number.POSITIVE_INFINITY;
  const rankOfEntry = (entry: SidebarEntry): number => (isRunEntry(entry) ? Math.min(...entry.lanes.map(rankOfNode)) : rankOfNode(entry));
  const rankOfWorktree = ({ group, groupKey }: WorktreeInFolder): number => {
    if (group.worktree?.pinnedAt !== undefined) return Number.NEGATIVE_INFINITY;
    if (group.space && liveSpaceIds.has(group.space.id) && group.sessions.length === 0 && !archiveAnchors.has(groupKey)) return Number.NEGATIVE_INFINITY;
    let best = archiveAnchors.get(groupKey) ?? Number.POSITIVE_INFINITY;
    const stack = [...group.sessions];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) continue;
      best = Math.min(best, rankOfNode(node));
      stack.push(...node.children);
    }
    return best;
  };
  const ranked = worktrees
    .map((worktree) => ({ worktree, rank: rankOfWorktree(worktree) }))
    .sort((left, right) => left.rank - right.rank);
  const merged: ListedEntry[] = [];
  let next = 0;
  for (const entry of entries) {
    const rank = rankOfEntry(entry);
    while (next < ranked.length && (ranked[next]?.rank ?? 0) < rank) {
      const item = ranked[next];
      if (item) merged.push({ listedWorktree: item.worktree });
      next += 1;
    }
    merged.push(entry);
  }
  for (; next < ranked.length; next += 1) {
    const item = ranked[next];
    if (item) merged.push({ listedWorktree: item.worktree });
  }
  return merged;
};
