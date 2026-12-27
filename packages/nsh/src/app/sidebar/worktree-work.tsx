import { requestNewFolder } from "@/components/session/sidebar/folders/newFolderRequest";
import { canAddSidebarSection, requestNewPinList } from "@/components/session/sidebar/sections/sectionActions";
import { useZoneProjectNames } from "@/components/session/sidebar/sessions/useZoneProjectNames";
import { worktreeFolderMemberId } from "@/components/session/sidebar/works/sidebarWorks";
import { useWorktreeWork } from "@/components/session/sidebar/works/useWorktreeWork";
import { useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { normalizePath } from "@/lib/pathNormalization";
import { sessionEvents } from "@/lib/sessionEvents";
import { SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";
import { formatDirectoryName } from "@/lib/utils";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionFoldersStore, type SessionFolder } from "@/stores/useSessionFoldersStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { WorktreeWorkRow, type WorkFolders, type WorktreeWorkRowProps } from "../../ui/worktree-work-row";

const NO_FOLDERS: readonly SessionFolder[] = [];

// React's WorktreeWorkRow reads its work (useWorktreeWork), the tracker opener, whether zone
// rows name their project, and the project's folders itself; the NSH row takes them as props.
export function SidebarWorktreeWorkRow(props: WorktreeWorkRowProps) {
  const hooked = useHook(() => ({
    work: useWorktreeWork({
      group: props.group,
      projectId: props.projectId,
      collapsed: props.collapsed,
      onNavigate: () => { if (props.mobileVariant) props.setSessionSwitcherOpen(false); },
    }),
    openTrackerItem: useOpenTrackerItem(),
    zoneProjectNames: useZoneProjectNames(),
  }));
  const pinLists = select(useSessionDisplayStore, (state) => state.pinLists);
  const canCreateList = select(useSessionDisplayStore, (state) => state.pinLists.length < SIDEBAR_PIN_LISTS_MAX && canAddSidebarSection(state.sections));
  const foldersMap = select(useSessionFoldersStore, (state) => state.foldersMap);
  const folders = (): WorkFolders | undefined => {
    const { project, directory } = hooked().work;
    const scopeKey = normalizePath(project?.path ?? null);
    const memberId = worktreeFolderMemberId(directory);
    if (!scopeKey || !memberId) return undefined;
    const list: readonly SessionFolder[] = foldersMap()[scopeKey] ?? NO_FOLDERS;
    const moveToFolder = (folderId: string | null) => {
      const store = useSessionFoldersStore.getState();
      if (folderId) store.addSessionToFolder(scopeKey, folderId, memberId);
      else store.removeSessionFromFolder(scopeKey, memberId);
    };
    return {
      list,
      currentFolderId: list.find((folder) => folder.sessionIds.includes(memberId))?.id ?? null,
      moveToFolder,
      newFolder: () => requestNewFolder({
        projectLabel: project?.label?.trim() || (project ? formatDirectoryName(project.path, null) : null),
        create: (name) => moveToFolder(useSessionFoldersStore.getState().createFolder(scopeKey, name).id),
      }),
    };
  };
  return (
    <WorktreeWorkRow
      {...props}
      work={hooked().work}
      zoneProjectNames={hooked().zoneProjectNames}
      folders={folders()}
      pinMenu={{ pinLists: pinLists(), canCreateList: canCreateList(), requestNewPinList }}
      openTrackerItem={(url: string, directory: string | null) => { void hooked().openTrackerItem(url, directory); }}
      requestDelete={(request) => sessionEvents.requestDelete({ ...request, sessions: [...request.sessions] })}
    />
  );
}
