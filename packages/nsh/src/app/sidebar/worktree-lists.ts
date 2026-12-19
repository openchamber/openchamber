import type { useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";

type Published = ReturnType<typeof useSessionUIStore.getState>;

export function sidebarWorktrees(
  projects: readonly { normalizedPath: string }[],
  native: ReadonlyMap<string, WorktreeMetadata[]>,
  published: Published["availableWorktreesByProject"],
  discovery: Published["worktreeDiscoveryByProject"],
): Map<string, WorktreeMetadata[]> {
  const worktrees = new Map(native);
  for (const { normalizedPath } of projects) {
    const known = published.get(normalizedPath);
    if (known) worktrees.set(normalizedPath, known);
    else if (discovery.get(normalizedPath) === "ready") worktrees.delete(normalizedPath);
  }
  return worktrees;
}
