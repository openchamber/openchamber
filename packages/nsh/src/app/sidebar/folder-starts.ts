import { cleanup, effect, signal, untracked, type Accessor } from "nsh";

import { traitsOf } from "@/lib/locations/traits";
import { opencodeClient } from "@/lib/opencode/client";
import { isOpenCodeTrustPaused, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import { normalizePath } from "@/lib/pathNormalization";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, select } from "../../state/bind";
import { shallow } from "../../state/zustand-shallow";

const NONE: ReadonlySet<string> = new Set();

export function folderStarts() {
  const failed = signal(NONE);
  const current = select(useDirectoryStore, (state) => normalizePath(state.currentDirectory));
  const ofSession = select(useSessionUIStore, (state) => normalizePath(state.currentSessionDirectory));
  const ofProject = select(useProjectsStore, (state) => normalizePath(state.projects.find(({ id }) => id === state.activeProjectId)?.path));
  const started = memo(() => [...new Set([current(), ofSession(), ofProject()])]
    .flatMap((directory) => (directory && !traitsOf(directory).foreignDisk ? [directory] : [])), shallow);
  const check = (directories: Iterable<string>) => {
    const runtime = getRuntimeKey();
    for (const directory of directories) void opencodeClient.getLocationAvailability(directory).then((availability) => {
      if (availability === "unknown" || runtime !== getRuntimeKey()) return;
      const known = untracked(failed);
      if (known.has(directory) === (availability === "missing")) return;
      const next = new Set(known);
      if (availability === "missing") next.add(directory);
      else next.delete(directory);
      failed.set(next);
    });
  };
  const recheck = () => check(untracked(failed));
  effect(() => check(started()));
  window.addEventListener("focus", recheck);
  cleanup(() => window.removeEventListener("focus", recheck));
  cleanup(subscribeRuntimeEndpointChanged(() => failed.set(NONE)));
  return { failed, recheck };
}

export function trustPauses(): Accessor<(directory: string) => boolean> {
  const changes = signal(0);
  cleanup(subscribeOpenCodeTrust(() => changes.update((count) => count + 1)));
  return () => {
    changes();
    return isOpenCodeTrustPaused;
  };
}
