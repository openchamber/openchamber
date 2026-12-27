import { cleanup, effect, signal, untracked, type Accessor } from "nsh";

import { getChatsRoot, subscribeChatsRoot } from "@/lib/chatDirectoryRoots";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { useSpaceArchivesStore } from "@/lib/spaces/space-archives";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { isSessionDirectoryAdmitted, resolveAdmittedLineageDirectory } from "@/sync/session-admission-rule";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { nativeSidebarLists } from "../ported/components/session/sidebar/nativeSidebarLists";
import { memo, select, track } from "../state/bind";
import { sidebarWorktrees } from "./sidebar/worktree-lists";

type OpenSession = { sessionId: Accessor<string | null>; ownDirectory: Accessor<string> };

export function openSessionDirectory(input: OpenSession): Accessor<string> {
  const projects = select(useProjectsStore, (state) => state.projects);
  const published = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const discovery = select(useSessionUIStore, (state) => state.worktreeDiscoveryByProject);
  const nestedOwners = select(useSessionUIStore, (state) => state.nestedSessionOwners);
  const held = select(useGlobalSessionsStore, (state) => state.entityById);
  const chatsRoot = signal(getChatsRoot());
  cleanup(subscribeChatsRoot(() => chatsRoot.set(getChatsRoot())));
  const worktrees = memo(() => sidebarWorktrees(
    projects().map(({ path }) => ({ normalizedPath: normalizePath(path) ?? path })),
    nativeSidebarLists().worktreesByProject, published(), discovery(),
  ));
  const isAdmitted = (directory: string | null, sessionId: string) => isSessionDirectoryAdmitted(directory, projects(), worktrees())
    || (directory !== null && nestedOwners().get(sessionId)?.directory === normalizePath(directory));

  const ancestry = (sessionId: string): Map<string, Session> => {
    const listed = nativeSidebarLists().sessions;
    const records = new Map<string, Session>();
    let id: string | undefined = sessionId;
    while (id && !records.has(id)) {
      const current: string = id;
      const record: Session | undefined = held().get(current) ?? listed.find((session) => session.id === current);
      if (!record) break;
      records.set(current, record);
      id = record.parentID;
    }
    return records;
  };

  return memo(() => {
    const id = input.sessionId();
    const own = input.ownDirectory();
    chatsRoot();
    track(useSpaceArchivesStore);
    if (!id || !own || isAdmitted(own, id)) return own;
    const records = ancestry(id);
    const parentId = records.get(id)?.parentID;
    return (parentId && resolveAdmittedLineageDirectory(parentId, records, isAdmitted)) || own;
  });
}

export function followSubchatDirectory(input: { sessionId: Accessor<string | null>; directory: Accessor<string> }): void {
  const stored = select(useSessionUIStore, (state) => state.newSessionDraft.open ? null : state.currentSessionId);
  const storedDirectory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  effect(() => {
    const id = input.sessionId();
    const directory = normalizePath(input.directory());
    if (!id || !directory || stored() !== id || normalizePath(storedDirectory()) === directory) return;
    untracked(() => {
      if (!useGlobalSessionsStore.getState().entityById.get(id)?.parentID) return;
      void useSessionUIStore.getState().setCurrentSession(id, directory, { confirmedDirectory: true });
    });
  });
}
