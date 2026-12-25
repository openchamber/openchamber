import { cleanup, effect, signal, untracked, type Accessor } from "nsh";

import { runBackgroundNetworkTask } from "@/lib/background-network";
import { git } from "@/lib/gitApi";
import { subscribeOpenchamberEvents } from "@/lib/openchamberEvents";
import { isOpenCodeTrustPaused, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";
import {
  findNestedSessionCandidates,
  NestedSessionOwnerDiscovery,
  readNestedWorktreePaths,
  type ReadOnlySessionAssociation,
} from "@/lib/worktrees/readOnlySessionAssociation";
import { useSessionUIStore } from "@/sync/session-ui-store";

type Owners = ReadonlyMap<string, ReadOnlySessionAssociation>;

const NONE: Owners = new Map();
const sameOwners = (left: Owners, right: Owners): boolean => left.size === right.size && [...left].every(([id, owner]) => {
  const other = right.get(id);
  return other?.directory === owner.directory && other.projectId === owner.projectId && other.projectRoot === owner.projectRoot;
});

export function nestedSessionOwners(input: {
  connection: Accessor<string | null>;
  sessions: Accessor<readonly Session[]>;
  projects: Accessor<readonly { id: string; normalizedPath: string }[]>;
  opencodeProjects: Accessor<readonly { id: string; worktree: string; vcs?: string | null }[]>;
  known: Accessor<ReadonlySet<string>>;
}): Accessor<Owners> {
  const owners = signal<Owners>(NONE);
  const publish = (next: Owners) => {
    if (sameOwners(untracked(owners), next)) return;
    owners.set(next);
    useSessionUIStore.setState({ nestedSessionOwners: new Map(next) });
  };
  const candidates = () => findNestedSessionCandidates(
    input.sessions(),
    input.projects().map(({ id, normalizedPath }) => ({ id, path: normalizedPath })),
    input.opencodeProjects().map(({ id, worktree, vcs }) => ({ id, worktree, vcs: vcs ?? undefined })),
    input.known(),
  );
  const reached = signal<string | null>(null);
  effect(() => {
    if (input.connection() !== null) reached.set(getRuntimeKey());
  });
  effect(() => {
    if (reached() === null) return;
    const isCurrent = captureRuntimeInstance();
    let active = true;
    const live = () => active && isCurrent();
    const current = () => untracked(candidates);
    const settle = () => {
      if (live()) publish(new Map([...discovery.owners(current())].filter(([, owner]) => !isOpenCodeTrustPaused(owner.directory))));
    };
    const discovery = new NestedSessionOwnerDiscovery(async (repository) => (await runBackgroundNetworkTask(() => (
      live() ? readNestedWorktreePaths(repository, git.worktree.list) : Promise.resolve(null)
    ))) ?? null, settle);
    effect(() => {
      const found = candidates();
      untracked(() => discovery.reconcile(found));
    });
    const stopEvents = subscribeOpenchamberEvents((event) => {
      if (event.type !== "event-stream-ready" && event.type !== "worktree-changed") return;
      const found = current();
      const changed = new Set(event.type === "worktree-changed" ? event.directories.map(normalizePath) : []);
      const affected = found.filter((entry) => !changed.size
        || changed.has(entry.repository) || changed.has(entry.directory) || changed.has(entry.projectRoot));
      discovery.invalidate(new Set(affected.map((entry) => entry.repository)), found);
    });
    const stopTrust = subscribeOpenCodeTrust(settle);
    cleanup(() => {
      active = false;
      discovery.dispose();
      stopEvents();
      stopTrust();
      untracked(() => publish(NONE));
    });
  });
  return owners;
}
