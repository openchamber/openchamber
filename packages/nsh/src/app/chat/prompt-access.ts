import { cleanup, effect, signal, untracked, type Accessor } from "nsh";

import { resolveChatPromptReadOnly } from "@/components/chat/chatPromptReadOnly";
import { useProjectFolderMissing } from "@/components/session/sidebar/projects/useProjectFolderMissing";
import { hasConfirmedChatsRoot, subscribeChatsRoot } from "@/lib/chatDirectoryRoots";
import { useWatchedFolderGone } from "@/lib/locations/folderPresence";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { movedToOf } from "@/lib/locations/machine-work-api";
import { normalizePath } from "@/lib/pathNormalization";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { ensureSpaceArchives, useSpaceArchiveOf, useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { formatDirectoryName } from "@/lib/utils";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { isSessionDirectoryAdmitted } from "@/sync/session-admission-rule";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { nativeSidebarLists } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { sameData } from "../../state/same-data";
import { folderGoneMove } from "../composer/folder-gone-move";
import { sidebarWorktrees } from "../sidebar/worktree-lists";
import type { PromptSession } from "./chat-data";

export function promptAccess(input: {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  session: Accessor<PromptSession | undefined>;
}) {
  const allowSubagents = select(useUIStore, (state) => state.allowPromptingSubagentSessions);
  const projects = select(useProjectsStore, (state) => state.projects);
  const projectsLoaded = select(useProjectsStore, (state) => state.hasServerSnapshot);
  const published = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const discovery = select(useSessionUIStore, (state) => state.worktreeDiscoveryByProject);
  const chatsRootReads = signal(0);
  cleanup(subscribeChatsRoot(() => chatsRootReads.update((count) => count + 1)));
  effect(() => {
    input.sessionId();
    untracked(ensureSpaceArchives);
  });

  const roots = memo(() => projects().map((project) => ({ normalizedPath: normalizePath(project.path) ?? project.path })));
  const worktrees = memo(() => sidebarWorktrees(roots(), nativeSidebarLists().worktreesByProject, published(), discovery()));
  const chatsRootKnown = () => {
    chatsRootReads();
    return hasConfirmedChatsRoot();
  };
  const foldersKnown = memo(() => projectsLoaded() && chatsRootKnown() && roots().every(({ normalizedPath }) => (
    nodeIdOfLocation(normalizedPath) !== null || discovery().get(normalizedPath) === "ready"
  )));

  const ownDirectory = memo(() => (input.sessionId() ? input.session()?.directory ?? null : null));
  const spaceArchive = useHook(() => useSpaceArchiveOf(input.sessionId() ? input.directory() : null));
  const folderGone = useHook(() => useWatchedFolderGone(ownDirectory()));
  let foundOutside: string | null = null;
  const outside = memo(() => {
    const own = ownDirectory();
    track(useSpaceArchivesStore);
    chatsRootReads();
    if (!own) foundOutside = null;
    else if (folderGone()) return own;
    else if (!input.session()?.parentID || isSessionDirectoryAdmitted(own, projects(), worktrees())) foundOutside = null;
    else if (foldersKnown()) foundOutside = own;
    return foundOutside === own ? own : null;
  });
  const move = folderGoneMove({
    get sessionId() { return input.sessionId(); },
    get directory() { return outside(); },
  });
  const statMissing = useHook(() => useProjectFolderMissing(folderGone() || nodeIdOfLocation(outside()) ? undefined : outside() ?? undefined));

  return {
    readOnly: memo(() => {
      const session = input.session();
      return spaceArchive() !== null || movedToOf(session?.metadata, input.sessionId()) !== null
        || resolveChatPromptReadOnly(session, allowSubagents(), false, outside() === null);
    }),
    outsideFolder: memo(() => {
      const directory = outside();
      if (!directory) return undefined;
      const folder = { name: formatDirectoryName(directory), directory, missing: folderGone() || statMissing() };
      return nodeIdOfLocation(outside()) ? { ...folder, machine: move.machineName() ?? "" } : folder;
    }, sameData),
    folderMove: move.host,
    spaceArchiveName: () => spaceArchive()?.name ?? null,
    operatorChild: () => isOperatorChildSession(input.session()),
  };
}
